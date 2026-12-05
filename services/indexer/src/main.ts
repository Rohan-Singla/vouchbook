/**
 * Indexer: follows every take's bet vault and pm-AMM market, decodes their transactions into
 * ChainEvents and produces them to Redpanda (`chain.events`, keyed by take id). The only service
 * that reads chain history.
 *
 * Per address the cursor in `indexer_cursor` is the newest signature already produced. Each pass
 * pages getSignaturesForAddress back from the newest to that cursor (or to the beginning), so a
 * restart, a crash or a missed poll is always caught up. Events are produced before the cursor
 * moves: a crash in between replays them, and consumers drop replays by event id.
 */
import { PublicKey, type ConfirmedSignatureInfo, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { connection, fetchTakes, takeCount, variant, type ChainTake } from "@backtake/chain";
import { Partitioners } from "kafkajs";
import { kafka, pg } from "@backtake/db";
import { CHAIN_EVENTS_TOPIC, type ChainEvent } from "@backtake/shared";
import { decodeExchangeTx, type TakeInfo } from "./decode-exchange";

const POLL_MS = Number(process.env.POLL_MS ?? 4000);
/** Settled takes still see claims, just rarely; they are polled on this slower beat. */
const IDLE_POLL_MS = Number(process.env.IDLE_POLL_MS ?? 60_000);
const REGISTRY_REFRESH_MS = Number(process.env.REGISTRY_REFRESH_MS ?? 60_000);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 4);
const SIG_PAGE = 1000; // getSignaturesForAddress maximum
const TX_BATCH = 20; // parsed transactions per JSON-RPC batch
const CHUNK = 100; // signatures produced and checkpointed together

type Followed = TakeInfo & {
  status: string;
  priceBps: number | null;
  lastPolled: number;
  lastActive: number;
};
const takes = new Map<number, Followed>();
const cursors = new Map<string, string>();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

/** Exchange takes: `vault` is the exchange market account, which every trade and claim touches. */
function infoOf(t: ChainTake): Followed {
  const prev = takes.get(t.id);
  const outcome = t.exchange?.outcome ? (variant(t.exchange.outcome) as "yes" | "no") : null;
  return {
    id: t.id,
    vault: t.take.betVault.toBase58(),
    creatorSide: variant(t.take.creatorSide) as "yes" | "no",
    winner: outcome,
    status: variant(t.take.status),
    priceBps: null,
    lastPolled: prev?.lastPolled ?? 0,
    lastActive: prev?.lastActive ?? 0,
  };
}

let registryBusy: Promise<void> | null = null;
/** Rebuild the take map from the registry. Concurrent callers share one in-flight read. */
function refreshRegistry(ids?: number[]): Promise<void> {
  if (!ids && registryBusy) return registryBusy;
  const run = (async () => {
    for (const t of await fetchTakes(ids)) {
      // Update in place: a sync in flight holds the same object.
      const prev = takes.get(t.id);
      if (prev) Object.assign(prev, infoOf(t));
      else takes.set(t.id, infoOf(t));
    }
  })();
  if (!ids) registryBusy = run.finally(() => (registryBusy = null));
  return run;
}

/** Signatures newer than `until`, newest first, paging back with `before` as far as needed. */
async function newSignatures(address: string, until: string | undefined): Promise<ConfirmedSignatureInfo[]> {
  const out: ConfirmedSignatureInfo[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await connection().getSignaturesForAddress(new PublicKey(address), { before, until, limit: SIG_PAGE }, "confirmed");
    out.push(...page);
    if (page.length < SIG_PAGE) return out;
    before = page[page.length - 1].signature;
  }
}

async function parsedTxs(sigs: string[]): Promise<(ParsedTransactionWithMeta | null)[]> {
  const out: (ParsedTransactionWithMeta | null)[] = [];
  for (let i = 0; i < sigs.length; i += TX_BATCH) {
    out.push(...(await connection().getParsedTransactions(sigs.slice(i, i + TX_BATCH), { maxSupportedTransactionVersion: 0, commitment: "confirmed" })));
  }
  return out;
}

let producer: ReturnType<ReturnType<typeof kafka>["producer"]>;

async function produce(events: ChainEvent[]) {
  if (events.length === 0) return;
  await producer.send({
    topic: CHAIN_EVENTS_TOPIC,
    acks: -1,
    messages: events.map((e) => ({ key: String(e.takeId), value: JSON.stringify(e) })),
  });
}

async function saveCursor(address: string, signature: string, slot: number) {
  await pg()`
    INSERT INTO indexer_cursor (address, last_signature, last_slot, updated_at)
    VALUES (${address}, ${signature}, ${slot}, now())
    ON CONFLICT (address) DO UPDATE SET last_signature = EXCLUDED.last_signature, last_slot = EXCLUDED.last_slot, updated_at = now()`;
  cursors.set(address, signature);
}


/** Catch one take up to the chain head. Returns the number of events produced. */
async function syncTake(take: Followed): Promise<number> {
  // Newest first from the node; oldest first here so one market's events reach the topic in chain order.
  const sigs = (await newSignatures(take.vault, cursors.get(take.vault))).reverse();
  let produced = 0;
  for (let i = 0; i < sigs.length; i += CHUNK) {
    const chunk = sigs.slice(i, i + CHUNK);
    const ok = chunk.filter((s) => s.err === null);
    const txs = await parsedTxs(ok.map((s) => s.signature));
    // A listed signature the node cannot return yet must not be skipped past; retry next pass.
    if (txs.some((tx) => tx === null)) throw new Error("transaction not available yet");
    const events: ChainEvent[] = [];
    txs.forEach((tx, j) => {
      const evs = decodeExchangeTx(tx!, ok[j].signature, take);
      // Claims after a resolve in the same pass need the winner before the next registry read.
      for (const e of evs) if (e.kind === "resolve") take.winner = e.side;
      events.push(...evs);
    });
    // Produce first, cursor second: a crash in between replays the chunk, never loses it.
    await produce(events);
    produced += events.length;
    const last = chunk.at(-1)!;
    await saveCursor(take.vault, last.signature, last.slot);
  }
  return produced;
}

let running = true;
/** Registry take count at the last full read; most takes may be pm-AMM ones this version skips. */
let seenCount = -1;
async function cycle() {
  const count = await takeCount();
  if (count !== seenCount) {
    await refreshRegistry();
    seenCount = count;
  }
  const now = Date.now();
  const due = [...takes.values()].filter(
    (t) => t.status === "open" || now - t.lastActive < 10 * 60_000 || now - t.lastPolled >= IDLE_POLL_MS,
  );
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (running && next < due.length) {
        const take = due[next++];
        try {
          const n = await syncTake(take);
          take.lastPolled = Date.now();
          if (n > 0) {
            take.lastActive = Date.now();
            log(`take ${take.id}: produced ${n} events`);
          }
        } catch (e) {
          log(`take ${take.id}: sync failed, retrying next pass:`, (e as Error).message);
        }
      }
    }),
  );
}

async function main() {
  for (const r of await pg()`SELECT address, last_signature FROM indexer_cursor WHERE last_signature IS NOT NULL`) {
    cursors.set(r.address, r.last_signature);
  }
  // Default (murmur2, Java-compatible) partitioner, named so kafkajs does not warn about it.
  producer = kafka().producer({ idempotent: true, maxInFlightRequests: 1, createPartitioner: Partitioners.DefaultPartitioner });
  await producer.connect();
  await refreshRegistry();
  log(`indexer: following ${takes.size} takes, ${cursors.size} cursors, poll ${POLL_MS}ms`);

  const registryTimer = setInterval(() => refreshRegistry().catch((e) => log("registry refresh failed:", e.message)), REGISTRY_REFRESH_MS);
  const stop = async () => {
    if (!running) return;
    running = false;
    clearInterval(registryTimer);
    log("indexer: stopping");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  while (running) {
    try {
      await cycle();
    } catch (e) {
      log("cycle failed:", (e as Error).message);
    }
    if (running) await Bun.sleep(POLL_MS);
  }
  await producer.disconnect();
  await pg().close();
  process.exit(0);
}

await main();
