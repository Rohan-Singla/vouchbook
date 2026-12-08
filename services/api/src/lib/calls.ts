import { pg } from "@backtake/db";
import { parseCall } from "./call-parse";
import { candles, coinOf, priceAt } from "./coingecko";
import type { XPost } from "./x";

/**
 * Logged calls: a price call a creator made on X, logged by a person and approved by an admin, then
 * scored here against CoinGecko. A touch call ("hits 300") scores as soon as the price gets there,
 * or as a miss at the deadline; a line call ("above 300") scores on the price at the deadline.
 */

export type CallKind = "hit-high" | "hit-low" | "above" | "below";
export const CALL_KINDS: CallKind[] = ["hit-high", "hit-low", "above", "below"];

/** Hourly candles land with a lag; a deadline is scored once this much has passed. */
const SETTLE_SECS = 2 * 3600;
const TICK_MS = Number(process.env.CALLS_TICK_MS ?? 120_000);
/** Calls per tick: each costs one or two CoinGecko requests. */
const PER_TICK = 10;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), "calls:", ...a);

export interface CallDraft {
  asset: string | null;
  kind: CallKind | null;
  target: number | null;
  deadlineTs: number | null;
  horizon: string | null;
  priceThen: number | null;
}

/** What a post seems to say, for the log form to start from. Everything stays editable. */
export async function draftOf(post: XPost): Promise<CallDraft> {
  const postedAt = Math.floor(Date.parse(post.createdAt) / 1000);
  const p = parseCall(post.text, postedAt);
  if (!p) return { asset: null, kind: null, target: null, deadlineTs: null, horizon: null, priceThen: null };
  const coin = await coinOf(p.asset).catch(() => null);
  const priceThen = coin ? await priceAt(coin.id, postedAt).catch(() => null) : null;
  const up = p.direction ? p.direction === "up" : priceThen ? p.target >= priceThen : true;
  const kind: CallKind = p.style === "line" ? (up ? "above" : "below") : up ? "hit-high" : "hit-low";
  return { asset: p.asset, kind, target: p.target, deadlineTs: p.deadlineTs, horizon: p.horizon, priceThen };
}

/** hit, miss, or null while it is still open. */
export async function scoreOne(c: { coin_id: string; kind: CallKind; target: number; posted_at: number; deadline_ts: number }, now: number) {
  const end = Math.min(now, c.deadline_ts);
  if (c.kind === "hit-high" || c.kind === "hit-low") {
    const rows = await candles(c.coin_id, c.posted_at, Math.max(end, c.posted_at + 3600));
    // CoinGecko stamps each hourly candle with its close time. Only candles wholly between the post
    // and the deadline count, so a high from before the post cannot score it (the first partial
    // hour is given up for that).
    for (const [ts, , high, low] of rows) {
      if (ts / 1000 - 3600 < c.posted_at || ts / 1000 > c.deadline_ts) continue;
      if (c.kind === "hit-high" ? high >= c.target : low <= c.target) return { result: "hit" as const, price: c.kind === "hit-high" ? high : low };
    }
    if (now < c.deadline_ts + SETTLE_SECS) return null;
    const close = await priceAt(c.coin_id, c.deadline_ts);
    return { result: "miss" as const, price: close };
  }
  if (now < c.deadline_ts + SETTLE_SECS) return null;
  const close = await priceAt(c.coin_id, c.deadline_ts);
  if (close === null) throw new Error("CoinGecko has no price at the deadline");
  const hit = c.kind === "above" ? close > c.target : close < c.target;
  return { result: hit ? ("hit" as const) : ("miss" as const), price: close };
}

/** Score the approved calls that are still open, the ones longest unchecked first. */
export async function scoreDue(now = Math.floor(Date.now() / 1000)) {
  const due = await pg()`SELECT id, coin_id, kind, target, posted_at, deadline_ts FROM calls
    WHERE status = 'approved' AND result IS NULL ORDER BY scored_at NULLS FIRST, deadline_ts LIMIT ${PER_TICK}`;
  let done = 0;
  for (const c of due as any[]) {
    const call = { coin_id: c.coin_id, kind: c.kind, target: Number(c.target), posted_at: Number(c.posted_at), deadline_ts: Number(c.deadline_ts) };
    try {
      const s = await scoreOne(call, now);
      if (s) {
        await pg()`UPDATE calls SET result = ${s.result}, price_end = ${s.price}, scored_at = now(), score_error = NULL WHERE id = ${c.id}`;
        done++;
      } else await pg()`UPDATE calls SET scored_at = now(), score_error = NULL WHERE id = ${c.id}`;
    } catch (e) {
      await pg()`UPDATE calls SET scored_at = now(), score_error = ${(e as Error).message.slice(0, 200)} WHERE id = ${c.id}`;
    }
  }
  if (done) log(`scored ${done}`);
  return done;
}

/** Started by the API when CALLS_SCORER=1, so only one process on the machine scores. */
export function startScorer() {
  const tick = () => scoreDue().catch((e) => log("tick failed:", (e as Error).message));
  tick();
  setInterval(tick, TICK_MS);
  log(`scoring every ${TICK_MS / 1000}s`);
}
