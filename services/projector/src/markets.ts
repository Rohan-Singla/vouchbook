import { fetchTakes, marketYesPrice, toJson, variant, vaultYesPrice, type ChainTake } from "@backtake/chain";
import { pg, redis, withDeadline } from "@backtake/db";
import { comparatorFromChain, kindOf, MARKETS_CHANNEL, sourceFromChain } from "@backtake/shared";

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
  const { take, vault, market } = t;
  if (!vault) return null; // a take always has a vault; a missing one is an RPC hiccup
  const creatorSide = variant(take.creatorSide) as "yes" | "no";
  const yes = vault.yesTotal.toNumber() / 1e6;
  const no = vault.noTotal.toNumber() / 1e6;
  const { comparator } = comparatorFromChain(take.comparator);
  const kind = kindOf(sourceFromChain(take.priceSource), comparator);
  const yesPrice = market ? marketYesPrice(market) : vaultYesPrice(vault);
  // Objects, not JSON strings: Bun's driver encodes an object as jsonb, while a string would be
  // stored as one jsonb string value.
  const terms = toJson(take) as object;
  const vaultJson = toJson(vault) as object;
  const marketJson = market ? (toJson(market) as object) : null;
  const resolution = take.resolution ? (toJson(take.resolution) as object) : null;

  const rows = await pg()`
    INSERT INTO markets (take_id, take_pda, bet_vault, market_pda, kind, status, creator_handle, creator_side, asset,
                         post_url, commit_end_ts, deadline_ts, terms, vault, market, yes_price, back_total, fade_total,
                         resolution, last_slot, updated_at)
    VALUES (${t.id}, ${t.pda.toBase58()}, ${take.betVault.toBase58()}, ${vault.launched ? vault.market.toBase58() : null},
            ${kind}, ${variant(take.status)}, ${take.creatorHandle}, ${creatorSide}, ${take.assetSymbol}, ${take.postUrl},
            ${take.commitEndTs.toNumber()}, ${take.deadlineTs.toNumber()}, ${terms}::jsonb, ${vaultJson}::jsonb,
            ${marketJson}::jsonb, ${yesPrice}, ${creatorSide === "yes" ? yes : no}, ${creatorSide === "yes" ? no : yes},
            ${resolution}::jsonb, ${t.slot}, now())
    ON CONFLICT (take_id) DO UPDATE SET
      market_pda = EXCLUDED.market_pda, kind = EXCLUDED.kind, status = EXCLUDED.status, terms = EXCLUDED.terms,
      vault = EXCLUDED.vault, market = EXCLUDED.market, yes_price = EXCLUDED.yes_price,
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
  // Bounded: while Valkey is down the client queues, and the sweep must keep writing Postgres.
  await withDeadline(redis().publish(MARKETS_CHANNEL, update), 1000);
  // Only once it went out: a failed publish is retried by the next sweep.
  lastPublished.set(id, sig);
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
