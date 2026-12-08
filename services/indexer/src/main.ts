/**
 * Indexer: follows every take's bet vault and pm-AMM market, decodes their transactions into
 * ChainEvents and produces them to Redpanda (`chain.events`, keyed by take id). The only service
 * that reads chain history.
 *
 * Per address the cursor in `indexer_cursor` is the newest signature already produced. Each pass
 * pages getSignaturesForAddress back from the newest to that cursor (or to the beginning), so a
 * restart, a crash or a missed poll is always caught up. Events are produced before the cursor
 * moves: a crash in between replays them, and consumers drop replays by event id.
 *
 * Polling is the safety net. For speed, every open take's vault and market are also watched over
 * the RPC websocket: a change means a new transaction, and that take is read at once, so a trade
 * reaches the topic about a second after it confirms instead of on the next poll.
 */
import { PublicKey, type ConfirmedSignatureInfo, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { ammReader, connection, fetchTakes, marketYesPrice, takeCount, variant, vaultYesPrice, type ChainTake } from "@backtake/chain";
import { Partitioners } from "kafkajs";
import { kafka, pg } from "@backtake/db";
import { CHAIN_EVENTS_TOPIC, type ChainEvent } from "@backtake/shared";
import { decodeTx, type TakeInfo } from "./decode";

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
  /** Pre-market order totals so far, known when this process has read the vault from its first signature. */
  totals?: { yes: number; no: number };
};
const takes = new Map<number, Followed>();
/** Watched account to its websocket subscription id. */
const watched = new Map<string, number>();
/** Takes whose accounts just changed, read before the next poll. */
const urgent = new Set<number>();
/** Ends the main loop's wait early; set while it waits. */
let wake: (() => void) | null = null;
const nudge = (id: number) => {
  urgent.add(id);
  wake?.();
};
const cursors = new Map<string, string>();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

function infoOf(t: ChainTake): Followed {
  const prev = takes.get(t.id);
  const launched = !!t.vault?.launched;
  return {
    id: t.id,
    vault: t.take.betVault.toBase58(),
    market: launched ? t.vault!.market.toBase58() : (prev?.market ?? null),
    creatorSide: variant(t.take.creatorSide) as "yes" | "no",
    yesMint: t.market?.yesMint.toBase58() ?? null,
    noMint: t.market?.noMint.toBase58() ?? null,
    winner: t.market?.winningSide === 1 ? "yes" : t.market?.winningSide === 2 ? "no" : null,
    status: variant(t.take.status),
    priceBps: launched ? t.vault!.priceBps : null,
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
    watchOpenTakes();
  })();
  if (!ids) registryBusy = run.finally(() => (registryBusy = null));
  return run;
}

/**
 * Keep a websocket account subscription on each open take's vault and market (trades only happen
 * while open), and drop the rest. web3.js reconnects and resubscribes on its own if the socket drops.
 */
function watchOpenTakes() {
  const want = new Map<string, number>();
  for (const t of takes.values()) {
    if (t.status !== "open") continue;
    want.set(t.vault, t.id);
    if (t.market) want.set(t.market, t.id);
  }
  for (const [address, sub] of watched) {
    if (want.has(address)) continue;
    connection().removeAccountChangeListener(sub).catch(() => {});
    watched.delete(address);
  }
  for (const [address, id] of want) {
    if (!watched.has(address)) watched.set(address, connection().onAccountChange(new PublicKey(address), () => nudge(id), "confirmed"));
  }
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

/**
 * The Yes price after the newest price-moving event, when it is cheap and exact: only if that
 * transaction is still the newest on its account, so the account as read now is its after-state.
 * Older events in a backfill get null; pm-AMM keeps no history of its reserves.
 */
async function attachHeadPrice(take: Followed, events: ChainEvent[]) {
  const last = events.at(-1);
  if (!last || last.yesPrice !== null) return;
  const address = last.kind === "order" || last.kind === "launch" ? take.vault : last.kind === "buy" || last.kind === "sell" ? take.market : null;
  if (!address) return;
  const amm = ammReader().program;
  const info = await connection().getAccountInfo(new PublicKey(address), "confirmed");
  const [newest] = await connection().getSignaturesForAddress(new PublicKey(address), { limit: 1 }, "confirmed");
  if (!info || newest?.signature !== last.signature) return;
  if (last.kind === "order" || last.kind === "launch") {
    const vault = amm.coder.accounts.decode("betVault", info.data);
    if (last.kind === "launch") last.yesPrice = vault.launched ? vault.priceBps / 10_000 : null;
    else if (!vault.launched) last.yesPrice = vaultYesPrice(vault);
  } else {
    const market = amm.coder.accounts.decode("market", info.data);
    last.yesPrice = marketYesPrice(market, market.lastAccrualTs.toNumber());
  }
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

type Pending = { sig: string; slot: number; err: boolean; rank: Map<string, number> };

/** Catch one take up to the chain head. Returns the number of events produced. */
async function syncTake(take: Followed): Promise<number> {
  // Launched since the last registry read: trades cannot be sized without the share mints.
  if (take.market && !take.yesMint) await refreshRegistry([take.id]);
  const addresses = [take.vault, ...(take.market ? [take.market] : [])];
  const lists = await Promise.all(addresses.map((a) => newSignatures(a, cursors.get(a))));

  // A transaction touching both the vault and the market (resolve, void) is one entry.
  const bySig = new Map<string, Pending>();
  lists.forEach((list, i) =>
    list.forEach((s, rank) => {
      const p = bySig.get(s.signature) ?? { sig: s.signature, slot: s.slot, err: s.err !== null, rank: new Map() };
      p.rank.set(addresses[i], rank);
      bySig.set(s.signature, p);
    }),
  );
  if (bySig.size === 0) return 0;
  // Oldest first so one market's events reach the topic in chain order. Within a slot, the
  // ledger order of whichever list holds the entry (rank 0 is newest).
  const sameSlot = (a: Pending, b: Pending) => {
    for (const [addr, r] of a.rank) if (b.rank.has(addr)) return b.rank.get(addr)! - r;
    return 0;
  };
  const ordered = [...bySig.values()].sort((a, b) => a.slot - b.slot || sameSlot(a, b));
  // Counting order totals from zero is only exact when this pass starts at the vault's first signature.
  if (!cursors.has(take.vault)) take.totals = { yes: 0, no: 0 };

  let produced = 0;
  let market = take.market;
  for (let i = 0; i < ordered.length; i += CHUNK) {
    const chunk = ordered.slice(i, i + CHUNK);
    const ok = chunk.filter((p) => !p.err);
    const txs = await parsedTxs(ok.map((p) => p.sig));
    // A listed signature the node cannot return yet must not be skipped past; retry next pass.
    if (txs.some((tx) => tx === null)) throw new Error("transaction not available yet");
    const totals = take.totals && { ...take.totals };
    const events: ChainEvent[] = [];
    txs.forEach((tx, j) => {
      if (!tx) return;
      const evs = decodeTx(tx, ok[j].sig, take, (m) => (market = m));
      for (const e of evs) {
        // Claims after a resolve in the same pass need the winner before the next registry read.
        if (e.kind === "resolve") take.winner = e.side;
        // The launch price is fixed on the vault at launch, so it is exact whenever known.
        if (e.kind === "launch" && take.priceBps !== null) e.yesPrice = take.priceBps / 10_000;
        // Pre-market odds after each order are the running totals, exact when counted from zero.
        if (e.kind === "order" && totals && e.side) {
          totals[e.side] += e.usdc;
          e.yesPrice = totals.yes / (totals.yes + totals.no);
        }
      }
      events.push(...evs);
    });
    if (i + CHUNK >= ordered.length) await attachHeadPrice(take, events);
    await produce(events);
    take.totals = totals; // only once produced, so a failed chunk is not counted twice
    produced += events.length;

    // Produce first, cursor second: a crash in between replays the chunk, never loses it.
    for (const address of addresses) {
      let best: Pending | null = null;
      for (const p of chunk) {
        const r = p.rank.get(address);
        if (r !== undefined && (best === null || r < best.rank.get(address)!)) best = p;
      }
      if (best) await saveCursor(address, best.sig, best.slot);
    }
  }
  if (market && market !== take.market) {
    // A launch: follow the new market from the next pass and pick up its mints.
    take.market = market;
    await refreshRegistry([take.id]);
  }
  return produced;
}

/** Read one take up to the head; never throws. Returns the events produced, or -1 on failure. */
async function syncOne(take: Followed): Promise<number> {
  try {
    const n = await syncTake(take);
    take.lastPolled = Date.now();
    if (n > 0) {
      take.lastActive = Date.now();
      log(`take ${take.id}: produced ${n} events`);
    }
    return n;
  } catch (e) {
    log(`take ${take.id}: sync failed, retrying next pass:`, (e as Error).message);
    return -1;
  }
}

/**
 * Read the takes whose accounts changed. The account can update a moment before the node lists
 * the new signature, so a take that yields nothing is tried once more shortly after.
 */
const RETRY_MS = 700;
/** Takes whose retry is already scheduled for the current change. */
const retried = new Set<number>();
async function syncUrgent() {
  const ids = [...urgent];
  urgent.clear();
  // At most CONCURRENCY takes at once, like the poll: a keeper pass can change dozens together.
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let id = ids.shift(); id !== undefined; id = ids.shift()) {
        const take = takes.get(id);
        if (!take) continue;
        const n = await syncOne(take);
        // One retry per change; after it, wait for the next change or poll.
        if (n <= 0 && !retried.has(id)) {
          retried.add(id);
          setTimeout(() => nudge(id), RETRY_MS);
        } else retried.delete(id);
      }
    }),
  );
}

let running = true;
async function cycle() {
  if ((await takeCount()) !== takes.size) await refreshRegistry();
  const now = Date.now();
  const due = [...takes.values()].filter(
    (t) => t.status === "open" || now - t.lastActive < 10 * 60_000 || now - t.lastPolled >= IDLE_POLL_MS,
  );
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (running && next < due.length) await syncOne(due[next++]);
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
  log(`indexer: following ${takes.size} takes, ${cursors.size} cursors, poll ${POLL_MS}ms, watching ${watched.size} accounts`);

  const registryTimer = setInterval(() => refreshRegistry().catch((e) => log("registry refresh failed:", e.message)), REGISTRY_REFRESH_MS);
  const stop = async () => {
    if (!running) return;
    running = false;
    clearInterval(registryTimer);
    wake?.();
    log("indexer: stopping");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  // One take is never read twice at once: urgent reads and full passes take turns on this loop.
  let lastCycle = 0;
  while (running) {
    if (urgent.size) await syncUrgent();
    if (Date.now() - lastCycle >= POLL_MS) {
      try {
        await cycle();
      } catch (e) {
        log("cycle failed:", (e as Error).message);
      }
      lastCycle = Date.now();
    }
    if (running && !urgent.size) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, Math.max(0, POLL_MS - (Date.now() - lastCycle)));
        wake = () => (clearTimeout(t), resolve());
      });
      wake = null;
    }
  }
  await producer.disconnect();
  await pg().close();
  process.exit(0);
}

await main();
