import { fetchTakes, toJson, variant, type ChainTake } from "@backtake/chain";
import { pg, redis } from "@backtake/db";
import { comparatorFromChain, kindOf, LIVE_CHANNEL, sourceFromChain } from "@backtake/shared";

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

/** Market rows we have written, so the full refresh only publishes what changed. */
const lastPublished = new Map<number, string>();
export const knownMarkets = () => lastPublished;

/** bigint columns of `markets`; Bun SQL returns int8 as strings, and every value here fits a double. */
const INT8 = new Set(["take_id", "commit_end_ts", "deadline_ts", "last_slot"]);
/** Postgres row as JSON-safe values with numbers as numbers. */
const plain = (row: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v !== null && (INT8.has(k) || typeof v === "bigint") ? Number(v) : v instanceof Date ? v.toISOString() : v]),
  );

/**
 * Upsert one market's chain state into `markets`. Current state always comes from the accounts,
 * never from summing deltas; `volume_usdc` and `trades` are the only columns events own, so the
 * upsert leaves them alone. A read older than the stored one (`last_slot`) is ignored.
 */
async function upsert(t: ChainTake): Promise<Record<string, unknown> | null> {
  const { take, exchange } = t;
  if (!exchange) return null;
  const creatorSide = variant(take.creatorSide) as "yes" | "no";
  const { comparator } = comparatorFromChain(take.comparator);
  const kind = kindOf(sourceFromChain(take.priceSource), comparator);
  const phase = variant(exchange.phase);
  // Yes price: the last match (live), or what the opening auction would clear at now (pre-market).
  // Stakes: mUSDC committed to each side, resting pre-market orders before the auction, the
  // auction's fills after it.
  const [book] = await pg()`SELECT phase, clearing_bps, min_total FROM book_markets WHERE take_id = ${t.id}`;
  const [last] = await pg()`SELECT yes_price_bps FROM fills WHERE take_id = ${t.id} AND status = 'settled' ORDER BY id DESC LIMIT 1`;
  let yes = 0;
  let no = 0;
  if (phase === "auction" && book?.phase !== "refunded") {
    const open = await pg()`SELECT outcome, COALESCE(sum((size - filled)::numeric * price_bps / 10000), 0)::float8 AS usdc
      FROM orders WHERE take_id = ${t.id} AND status = 'open' AND side = 'buy' GROUP BY outcome`;
    for (const r of open) (r.outcome === "yes" ? (yes = r.usdc / 1e6) : (no = r.usdc / 1e6));
  } else if (book?.clearing_bps) {
    yes = (exchange.auctionYes.toNumber() * book.clearing_bps) / 1e10;
    no = (exchange.auctionNo.toNumber() * (10_000 - book.clearing_bps)) / 1e10;
  }
  const outcome = exchange.outcome ? variant(exchange.outcome) : null;
  const yesPrice = outcome ? (outcome === "yes" ? 1 : 0) : last ? last.yes_price_bps / 10_000 : yes + no > 0 ? yes / (yes + no) : null;
  // Objects, not JSON strings: Bun's driver encodes an object as jsonb, while a string would be
  // stored as one jsonb string value.
  const terms = toJson(take) as object;
  const exchangeJson = { ...(toJson(exchange) as object), book: book ? { phase: book.phase, clearingBps: book.clearing_bps, minTotal: book.min_total } : null };
  const resolution = take.resolution ? (toJson(take.resolution) as object) : null;

  const rows = await pg()`
    INSERT INTO markets (take_id, take_pda, bet_vault, market_pda, kind, status, creator_handle, creator_side, asset,
                         post_url, commit_end_ts, deadline_ts, terms, exchange, yes_price, back_total, fade_total,
                         resolution, last_slot, updated_at)
    VALUES (${t.id}, ${t.pda.toBase58()}, ${take.betVault.toBase58()}, ${take.betVault.toBase58()},
            ${kind}, ${variant(take.status)}, ${take.creatorHandle}, ${creatorSide}, ${take.assetSymbol}, ${take.postUrl},
            ${take.commitEndTs.toNumber()}, ${take.deadlineTs.toNumber()}, ${terms}::jsonb, ${exchangeJson}::jsonb,
            ${yesPrice}, ${creatorSide === "yes" ? yes : no}, ${creatorSide === "yes" ? no : yes},
            ${resolution}::jsonb, ${t.slot}, now())
    ON CONFLICT (take_id) DO UPDATE SET
      kind = EXCLUDED.kind, status = EXCLUDED.status, terms = EXCLUDED.terms,
      exchange = EXCLUDED.exchange, yes_price = EXCLUDED.yes_price,
      back_total = EXCLUDED.back_total, fade_total = EXCLUDED.fade_total, resolution = EXCLUDED.resolution,
      last_slot = EXCLUDED.last_slot, updated_at = now()
    WHERE markets.last_slot <= EXCLUDED.last_slot
    RETURNING *`;
  if (rows.length) return plain(rows[0]);
  // Stale read: keep what is stored, but still return it so the caller can publish if asked.
  const [cur] = await pg()`SELECT * FROM markets WHERE take_id = ${t.id}`;
  return cur ? plain(cur) : null;
}

/** A small update on the all-markets channel, which the API relays to browsers. */
async function publish(row: Record<string, unknown>, force: boolean) {
  const id = Number(row.take_id);
  // Compare without updated_at, which changes on every write.
  const { updated_at: _, ...stable } = row;
  const sig = JSON.stringify(stable);
  if (!force && lastPublished.get(id) === sig) return;
  lastPublished.set(id, sig);
  const update = JSON.stringify({
    takeId: id,
    status: row.status,
    yesPrice: row.yes_price,
    backTotal: row.back_total,
    fadeTotal: row.fade_total,
    volumeUsdc: row.volume_usdc,
    trades: row.trades,
    lastSlot: row.last_slot,
  });
  // One channel: the API fans each update out to per-market WebSocket topics itself.
  await redis().publish(LIVE_CHANNEL, update);
}

/**
 * Re-read takes from chain and write them to Postgres and Valkey. With `ids`, those takes (after
 * events touched them; always published); without, every take (the periodic sweep, which only
 * publishes rows that changed).
 */
export async function refreshMarkets(ids?: number[]): Promise<number> {
  const chainTakes = await fetchTakes(ids);
  let n = 0;
  for (const t of chainTakes) {
    const row = await upsert(t);
    if (!row) continue;
    n++;
    try {
      await publish(row, ids !== undefined);
    } catch (e) {
      // Valkey is a cache: a miss there must not stop Postgres from being current.
      log(`take ${t.id}: valkey publish failed:`, (e as Error).message);
    }
  }
  return n;
}
