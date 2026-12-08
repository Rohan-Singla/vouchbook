import { pg } from "@backtake/db";
import type { CallKind, LoggedCall } from "@backtake/shared";
import { parseCall } from "./call-parse";
import { HOURLY_MAX, candles, coinIdOf, priceAt } from "./coingecko";
import type { XPost } from "./x";

/**
 * Logged calls: a price call a creator made on X, logged by a person and approved by an admin, then
 * scored here against CoinGecko. A touch call ("hits 300") scores as soon as the price gets there,
 * or as a miss at the deadline; a line call ("above 300") scores on the price at the deadline.
 */

/** X's embed data serves post text HTML-escaped ("&gt;", "&amp;"); "$SOL > 200" only parses decoded. */
export const unescapeHtml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** A calls row as the API returns it. */
export const toCall = (r: any): LoggedCall => ({
  id: Number(r.id),
  handle: r.handle,
  url: r.url,
  text: r.text,
  postedAt: Number(r.posted_at),
  asset: r.asset,
  kind: r.kind,
  target: Number(r.target),
  deadlineTs: Number(r.deadline_ts),
  priceThen: r.price_then === null ? null : Number(r.price_then),
  tone: r.tone,
  result: r.result,
  priceEnd: r.price_end === null ? null : Number(r.price_end),
});

/** Hourly candles land with a lag; a deadline is scored once this much has passed. */
const SETTLE_SECS = 2 * 3600;
/** A resumed touch read starts this far back, over candles that may have landed late. */
const RESUME_OVERLAP_SECS = 6 * 3600;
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
  const p = parseCall(unescapeHtml(post.text), postedAt);
  if (!p) return { asset: null, kind: null, target: null, deadlineTs: null, horizon: null, priceThen: null };
  const coinId = await coinIdOf(p.asset).catch(() => null);
  const priceThen = coinId ? await priceAt(coinId, postedAt).catch(() => null) : null;
  const up = p.direction ? p.direction === "up" : priceThen ? p.target >= priceThen : true;
  const kind: CallKind = p.style === "line" ? (up ? "above" : "below") : up ? "hit-high" : "hit-low";
  return { asset: p.asset, kind, target: p.target, deadlineTs: p.deadlineTs, horizon: p.horizon, priceThen };
}

const DAY = 86400;
/** Hourly candles at each end of a long window, so the first and last day are not lost to daily ones. */
const EDGE_SECS = 2 * DAY;

/**
 * The first high (or low) that reached `target` in candles that closed wholly inside [from, to],
 * or null. Up to 31 days is read hourly; a longer window reads whole days in the middle and hourly
 * candles at both ends. A candle is stamped with its close, so it covers [ts - width, ts].
 */
async function touched(coinId: string, up: boolean, target: number, from: number, to: number): Promise<number | null> {
  const reach = (rows: number[][], width: number, a: number, b: number) => {
    for (const [ts, , high, low] of rows) {
      const close = ts / 1000;
      if (close - width < a || close > b) continue;
      if (up ? high >= target : low <= target) return up ? high : low;
    }
    return null;
  };
  if (to - from <= HOURLY_MAX) return reach(await candles(coinId, from, to, "hourly"), 3600, from, to);
  return (
    (await touched(coinId, up, target, from, from + EDGE_SECS)) ??
    reach(await candles(coinId, from, to, "daily"), DAY, from, to) ??
    (await touched(coinId, up, target, to - EDGE_SECS, to))
  );
}

/** hit, miss, or null while it is still open. */
/**
 * hit or miss once decided; for an open touch call, `checkedTo` is how far it has now been read
 * without a hit, so the next pass starts there.
 */
export async function scoreOne(
  c: { coin_id: string; kind: CallKind; target: number; posted_at: number; deadline_ts: number; checked_to?: number | null },
  now: number,
): Promise<{ result: "hit" | "miss"; price: number | null } | { checkedTo: number } | null> {
  if (c.kind === "hit-high" || c.kind === "hit-low") {
    // Only candles wholly after the post count, so a high from before it cannot score the call (the
    // first partial hour is given up for that). Reads up to the last whole hour: no later candle
    // has closed, and a steady `to` keeps the cache key. Candles near the end of a past read can
    // still be revised, so a read resumes RESUME_OVERLAP_SECS before where the last one stopped.
    const end = Math.min(Math.floor(now / 3600) * 3600, c.deadline_ts);
    const from = Math.max(c.posted_at, Math.floor(((c.checked_to ?? 0) - RESUME_OVERLAP_SECS) / 3600) * 3600);
    const price = end > from ? await touched(c.coin_id, c.kind === "hit-high", c.target, from, end) : null;
    if (price !== null) return { result: "hit", price };
    if (now < c.deadline_ts + SETTLE_SECS) return { checkedTo: end };
    return { result: "miss", price: await priceAt(c.coin_id, c.deadline_ts) };
  }
  if (now < c.deadline_ts + SETTLE_SECS) return null;
  const close = await priceAt(c.coin_id, c.deadline_ts);
  if (close === null) throw new Error("CoinGecko has no price at the deadline");
  const hit = c.kind === "above" ? close > c.target : close < c.target;
  return { result: hit ? ("hit" as const) : ("miss" as const), price: close };
}

/** Score the approved calls that are still open, the ones longest unchecked first. */
export async function scoreDue(now = Math.floor(Date.now() / 1000)) {
  // Only calls that can be decided now: touch calls any time, line calls once the deadline has
  // settled. Jokes are never counted, so they are not scored.
  const due = await pg()`SELECT id, coin_id, kind, target, posted_at, deadline_ts, checked_to FROM calls
    WHERE status = 'approved' AND tone = 'serious' AND result IS NULL
      AND (kind IN ('hit-high', 'hit-low') OR deadline_ts <= ${now - SETTLE_SECS})
    ORDER BY scored_at NULLS FIRST, deadline_ts LIMIT ${PER_TICK}`;
  let done = 0;
  for (const c of due as any[]) {
    const call = {
      coin_id: c.coin_id,
      kind: c.kind,
      target: Number(c.target),
      posted_at: Number(c.posted_at),
      deadline_ts: Number(c.deadline_ts),
      checked_to: c.checked_to === null ? null : Number(c.checked_to),
    };
    try {
      const s = await scoreOne(call, now);
      if (s && "result" in s) {
        await pg()`UPDATE calls SET result = ${s.result}, price_end = ${s.price}, scored_at = now(), score_error = NULL WHERE id = ${c.id}`;
        done++;
      } else await pg()`UPDATE calls SET scored_at = now(), score_error = NULL, checked_to = ${s ? s.checkedTo : call.checked_to} WHERE id = ${c.id}`;
    } catch (e) {
      await pg()`UPDATE calls SET scored_at = now(), score_error = ${(e as Error).message.slice(0, 200)} WHERE id = ${c.id}`;
    }
  }
  if (done) log(`scored ${done}`);
  return done;
}

/** Started by the API when CALLS_SCORER=1, so only one process on the machine scores. */
export function startScorer() {
  // A slow CoinGecko can make a pass outlast the interval; the next one waits rather than repeating it.
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    await scoreDue().catch((e) => log("tick failed:", (e as Error).message));
    running = false;
  };
  tick();
  setInterval(tick, TICK_MS);
  log(`scoring every ${TICK_MS / 1000}s`);
}
