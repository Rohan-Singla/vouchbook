/**
 * Projector: consumes `chain.events` (consumer group `projector`) into Postgres and Valkey.
 *
 * Each event is applied in one transaction guarded by `applied_events`, so a replayed event (a
 * reset offset, an indexer re-run from a cleared cursor) changes nothing. Event deltas only feed
 * what the chain does not keep: per-wallet positions and per-market volume and trade count. Every
 * other market column is re-read from chain after the batch, and swept every REFRESH_MS so markets
 * with no events (new ones, ones the keeper resolved) are current too.
 */
import { kafka, pg } from "@backtake/db";
import { CHAIN_EVENTS_TOPIC, HOUSE_WALLET, type ChainEvent } from "@backtake/shared";
import { knownMarkets, refreshMarkets } from "./markets";
import { notify } from "./notify";

const REFRESH_MS = Number(process.env.REFRESH_MS ?? 45_000);
const GROUP = process.env.KAFKA_GROUP ?? "projector";
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

const KINDS = new Set(["order", "buy", "sell", "redeem", "claim", "refund", "launch", "resolve", "void"]);
function parse(value: Buffer | null): ChainEvent | null {
  try {
    const e = JSON.parse(value?.toString() ?? "") as ChainEvent;
    if (typeof e.id !== "string" || !Number.isSafeInteger(e.takeId) || !KINDS.has(e.kind)) return null;
    if (!(e.usdc >= 0 && e.shares >= 0)) return null;
    return e;
  } catch {
    return null;
  }
}

/** Apply one event. Returns false when it had been applied before. */
class MarketNotReady extends Error {
  constructor(id: number) {
    super(`market ${id} has no row yet`);
  }
}

async function apply(e: ChainEvent): Promise<boolean> {
  return pg().begin(async (tx) => {
    const fresh = await tx`INSERT INTO applied_events (id, slot) VALUES (${e.id}, ${e.slot}) ON CONFLICT DO NOTHING RETURNING id`;
    if (fresh.length === 0) return false;

    if (e.wallet && e.kind !== "launch" && e.kind !== "resolve" && e.kind !== "void") {
      const d = { pmYes: 0, pmNo: 0, yes: 0, no: 0, spent: 0, received: 0 };
      const yes = e.side === "yes";
      switch (e.kind) {
        case "order":
          if (yes) d.pmYes = e.usdc;
          else d.pmNo = e.usdc;
          d.spent = e.usdc;
          break;
        case "buy":
          if (yes) d.yes = e.shares;
          else d.no = e.shares;
          d.spent = e.usdc;
          break;
        case "sell":
          if (yes) d.yes = -e.shares;
          else d.no = -e.shares;
          d.received = e.usdc;
          break;
        case "redeem":
          d.yes = -e.shares;
          d.no = -e.shares;
          d.received = e.usdc;
          break;
        case "claim":
        case "refund":
          d.received = e.usdc;
          break;
      }
      // claim_winnings burns every share the wallet holds on both sides (its amount argument is
      // ignored on chain); the indexer marks it with the winning side. A pre-market claim has none.
      const burnAll = e.kind === "claim" && e.side !== null;
      await tx`
        INSERT INTO positions (wallet, take_id, premarket_yes, premarket_no, yes_shares, no_shares, spent, received, updated_at)
        VALUES (${e.wallet}, ${e.takeId}, ${d.pmYes}, ${d.pmNo}, ${d.yes}, ${d.no}, ${d.spent}, ${d.received}, now())
        ON CONFLICT (wallet, take_id) DO UPDATE SET
          premarket_yes = positions.premarket_yes + EXCLUDED.premarket_yes,
          premarket_no  = positions.premarket_no + EXCLUDED.premarket_no,
          yes_shares    = CASE WHEN ${burnAll} THEN 0 ELSE positions.yes_shares + EXCLUDED.yes_shares END,
          no_shares     = CASE WHEN ${burnAll} THEN 0 ELSE positions.no_shares + EXCLUDED.no_shares END,
          spent         = positions.spent + EXCLUDED.spent,
          received      = positions.received + EXCLUDED.received,
          updated_at    = now()`;
    }

    // Volume counts every mUSDC that changed hands for a side: pre-market orders, buys and sells.
    // The house's seed is liquidity, not trading, and is left out.
    if ((e.kind === "order" || e.kind === "buy" || e.kind === "sell") && e.wallet !== HOUSE_WALLET) {
      const hit = await tx`UPDATE markets SET volume_usdc = volume_usdc + ${e.usdc / 1e6}, trades = trades + 1 WHERE take_id = ${e.takeId} RETURNING 1`;
      // No row yet (the chain read for a new market lagged): roll back, so the event is retried
      // rather than marked applied with its volume lost.
      if (!hit.length) throw new MarketNotReady(e.takeId);
    }
    return true;
  });
}

async function main() {
  // Every market row exists before the first event, so the volume UPDATE always has a row to hit.
  log(`projector: initial refresh wrote ${await refreshMarkets()} markets`);

  let sweeping = false;
  const sweep = setInterval(async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      await refreshMarkets();
    } catch (e) {
      log("sweep failed:", (e as Error).message);
    } finally {
      sweeping = false;
    }
  }, REFRESH_MS);

  const consumer = kafka().consumer({ groupId: GROUP });
  await consumer.connect();
  await consumer.subscribe({ topic: CHAIN_EVENTS_TOPIC, fromBeginning: true });
  await consumer.run({
    eachBatchAutoResolve: false,
    eachBatch: async ({ batch, resolveOffset, heartbeat, commitOffsetsIfNecessary, isRunning, isStale }) => {
      const touched = new Set<number>();
      const fresh: ChainEvent[] = [];
      let applied = 0;
      let dup = 0;
      for (const m of batch.messages) {
        if (!isRunning() || isStale()) break;
        const e = parse(m.value);
        if (!e) {
          // A message that can never apply must not block its partition; it stays in the topic.
          log(`skipping malformed message at ${batch.partition}:${m.offset}`);
        } else {
          if (!knownMarkets().has(e.takeId)) await refreshMarkets([e.takeId]);
          let ok: boolean;
          try {
            ok = await apply(e);
          } catch (err) {
            if (!(err instanceof MarketNotReady)) throw err;
            // Stop here without resolving this offset; the next fetch starts again from it.
            log(`${err.message}; retrying from ${batch.partition}:${m.offset}`);
            await Bun.sleep(2000);
            break;
          }
          if (ok) {
            applied++;
            touched.add(e.takeId);
            fresh.push(e);
          } else dup++;
        }
        resolveOffset(m.offset);
        await heartbeat();
      }
      // State comes from chain, once per batch per market rather than once per event.
      if (touched.size) await refreshMarkets([...touched]);
      // After the refresh, so a resolve notice goes out with positions current. Never blocks the topic.
      if (fresh.length) notify(fresh).catch((err) => log("notify failed:", (err as Error).message));
      await commitOffsetsIfNecessary();
      if (applied || dup) log(`partition ${batch.partition}: applied ${applied}, already applied ${dup}, markets refreshed ${touched.size}`);
    },
  });

  const stop = async () => {
    log("projector: stopping");
    clearInterval(sweep);
    await consumer.disconnect();
    await pg().close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

await main();
