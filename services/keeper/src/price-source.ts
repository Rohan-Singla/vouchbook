// Settlement price for a take: CoinGecko on-chain pool OHLCV.
//
// Rule (published on every take): the mean of the 1-minute closes of the take's pool over the
// `observationWindowSecs` ending at the deadline. A minute with no trades has no candle; it takes
// the previous minute's close, since the price did not move. If there is no candle in the window
// or in the 60 minutes before it, the observation is unavailable and the take is not resolved.

import { cached, redis, withDeadline } from "@backtake/db";
import { formatPrice, priceFromNumber, priceGt, type Price } from "@backtake/shared";
import { createHash } from "node:crypto";

export interface Observation {
  price: number;
  /** Deadline the window ends at. */
  observedAt: number;
  minutes: { ts: number; close: number; filled: boolean }[];
  sourceUrl: string;
  /** sha256 of the raw response body, recorded on-chain as evidence_hash. */
  evidenceHash: Uint8Array;
  rawBody: string;
}

export type ObserveResult = { ok: true; obs: Observation } | { ok: false; reason: string };

const LOOKBACK_MINUTES = 60;

const PUBLIC_BASE = "https://api.geckoterminal.com/api/v2";

/**
 * `token=base` is CoinGecko's default, stated explicitly: the take's asset must be the pool's
 * base token (take:new checks this), or the candles would be the other token's price.
 */
function ohlcvPath(network: string, pool: string, deadlineTs: number, windowSecs: number) {
  const limit = Math.floor(windowSecs / 60) + LOOKBACK_MINUTES;
  return `/networks/${network}/pools/${pool}/ohlcv/minute?aggregate=1&currency=usd&token=base&limit=${limit}&before_timestamp=${deadlineTs}`;
}

/** Keyless URL for the same candles, recorded on-chain as evidence (max 200 bytes). */
export const publicEvidenceUrl = (network: string, pool: string, deadlineTs: number, windowSecs: number) =>
  PUBLIC_BASE + ohlcvPath(network, pool, deadlineTs, windowSecs);

function endpoint(network: string, pool: string, deadlineTs: number, windowSecs: number) {
  const key = process.env.COINGECKO_API_KEY;
  const path = ohlcvPath(network, pool, deadlineTs, windowSecs);
  return key
    ? { url: `https://pro-api.coingecko.com/api/v3/onchain${path}`, headers: { "x-cg-pro-api-key": key } }
    : { url: PUBLIC_BASE + path, headers: {} as Record<string, string> };
}

export async function observe(
  network: string,
  pool: string,
  deadlineTs: number,
  windowSecs: number,
): Promise<ObserveResult> {
  if (windowSecs <= 0 || windowSecs % 60 !== 0) return { ok: false, reason: `window ${windowSecs}s is not whole minutes` };
  const windowMinutes = windowSecs / 60;
  const start = deadlineTs - windowMinutes * 60;
  const { url, headers } = endpoint(network, pool, deadlineTs, windowSecs);

  const res = await fetch(url, { headers: { accept: "application/json", ...headers } });
  const rawBody = await res.text();
  if (!res.ok) return { ok: false, reason: `HTTP ${res.status} from price source` };

  // Each row: [open_ts, open, high, low, close, volume]. Newest first.
  const rows: number[][] = JSON.parse(rawBody)?.data?.attributes?.ohlcv_list ?? [];
  const closeAt = new Map(rows.map((r) => [r[0], r[4]]));

  // `limit` counts candles, not minutes, so on a thin pool rows can reach further back than the
  // lookback. Only a close inside the lookback may seed the window.
  let last: number | undefined;
  for (const r of [...rows].sort((a, b) => a[0] - b[0])) {
    if (r[0] < start && r[0] >= start - LOOKBACK_MINUTES * 60) last = r[4];
  }

  const minutes: Observation["minutes"] = [];
  for (let ts = start; ts < deadlineTs; ts += 60) {
    const c = closeAt.get(ts);
    if (c !== undefined) last = c;
    if (last === undefined) return { ok: false, reason: `no trade in the window or the ${LOOKBACK_MINUTES} minutes before it` };
    minutes.push({ ts, close: last, filled: c === undefined });
  }

  const price = minutes.reduce((s, m) => s + m.close, 0) / minutes.length;
  return {
    ok: true,
    obs: {
      price,
      observedAt: deadlineTs,
      minutes,
      sourceUrl: url,
      evidenceHash: new Uint8Array(createHash("sha256").update(rawBody).digest()),
      rawBody,
    },
  };
}

export async function poolInfo(network: string, pool: string) {
  const key = process.env.COINGECKO_API_KEY;
  const path = `/networks/${network}/pools/${pool}?include=base_token`;
  const url = key ? `https://pro-api.coingecko.com/api/v3/onchain${path}` : PUBLIC_BASE + path;
  const res = await fetch(url, { headers: key ? { "x-cg-pro-api-key": key } : {} });
  if (!res.ok) throw new Error(`pool lookup ${res.status}`);
  const body = await res.json();
  const a = body.data.attributes;
  const base = (body.included ?? []).find((x: { type: string }) => x.type === "token")?.attributes;
  return {
    name: String(a.name),
    liquidityUsd: Number(a.reserve_in_usd),
    priceUsd: Number(a.base_token_price_usd),
    baseSymbol: base ? String(base.symbol) : null,
  };
}

// ---------- the other market types ----------

const MAIN = "https://pro-api.coingecko.com/api/v3";
// Evidence links point at the public API where it serves the endpoint without a key. Fear & Greed
// is Pro-only on both hosts (checked: the public host answers error_code 10005), so it keeps MAIN.
const PUBLIC_MAIN = "https://api.coingecko.com/api/v3";
// Candle pages that ended over an hour ago are settled, so a retry does not fetch them again. They
// live in Valkey (shared by every keeper, kept across restarts) with a set per pool, so the keeper
// can drop a pool's pages once its result is recorded (forgetPages). A day's TTL bounds the rest.
const PAGE_TTL_SECS = 86400;
/** How long after the deadline a trade waits when its result rests on the last minute's candle. */
const NEITHER_WAIT_SECS = 600;
const pageKey = (path: string) => `keeper:page:${path}`;
const poolPagesKey = (pool: string) => `keeper:pages:${pool}`;
const sha = (s: string) => new Uint8Array(createHash("sha256").update(s).digest());

async function getMain(path: string) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is needed for this market type");
  const res = await fetch(MAIN + path, { headers: { accept: "application/json", "x-cg-pro-api-key": key } });
  const raw = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${path.split("?")[0]}`);
  return raw;
}

export async function forgetPages(pool: string) {
  try {
    const keys = await withDeadline(redis().smembers(poolPagesKey(pool)));
    if (keys.length) await withDeadline(redis().del(...keys, poolPagesKey(pool)));
  } catch {
    // Left to expire with their TTL.
  }
}

export interface TakeObservation {
  value: number;
  evidenceUrl: string;
  evidenceHash: Uint8Array;
  rawBody: string;
}
/** `final` means waiting cannot help (a trade whose order is unknown), so the take is void now. */
export type TakeObserveResult = { ok: true; obs: TakeObservation } | { ok: false; reason: string; final?: boolean };

/**
 * Every 1-minute candle of the pool from `fromTs` to `deadlineTs`, oldest first, each with the path
 * of the page it came from. Pages back 1000 candles at a time; every page's raw body is returned
 * for the evidence hash.
 */
async function minuteCandles(network: string, pool: string, fromTs: number, deadlineTs: number) {
  const key = process.env.COINGECKO_API_KEY;
  const bodies: string[] = [];
  const candles: { row: number[]; path: string }[] = [];
  const seen = new Set<number>();
  let before = deadlineTs;
  // 1000 one-minute candles per page; enough pages to cover the whole live period (up to ~90 days).
  const pages = Math.ceil((deadlineTs - fromTs) / 60_000) + 1;
  for (let page = 0; page < pages && before > fromTs; page++) {
    const path = `/networks/${network}/pools/${pool}/ohlcv/minute?aggregate=1&currency=usd&token=base&limit=1000&before_timestamp=${before}`;
    // The cache only saves CoinGecko calls; if Valkey is down, fetch as if it were empty.
    let raw = await withDeadline(redis().get(pageKey(path))).catch(() => null);
    if (raw === null) {
      const url = key ? `${MAIN}/onchain${path}` : PUBLIC_BASE + path;
      const res = await fetch(url, { headers: key ? { "x-cg-pro-api-key": key } : {} });
      raw = await res.text();
      if (!res.ok) return { error: `HTTP ${res.status} from price source` } as const;
      if (before < Date.now() / 1000 - 3600 && JSON.parse(raw)?.data?.attributes?.ohlcv_list?.length) {
        const page = raw;
        await withDeadline(Promise.all([
          redis().set(pageKey(path), page, "EX", PAGE_TTL_SECS),
          redis().sadd(poolPagesKey(pool), pageKey(path)),
          redis().expire(poolPagesKey(pool), PAGE_TTL_SECS),
        ])).catch(() => {});
      }
    }
    bodies.push(raw);
    const rows: number[][] = JSON.parse(raw)?.data?.attributes?.ohlcv_list ?? [];
    if (!rows.length) break;
    // A boundary candle can come back on two pages; the first (newer) page's copy is kept.
    for (const r of rows) if (r[0] >= fromTs && r[0] < deadlineTs && !seen.has(r[0])) {
      seen.add(r[0]);
      candles.push({ row: r, path });
    }
    before = Math.min(...rows.map((r) => r[0]));
  }
  candles.sort((a, b) => a.row[0] - b.row[0]);
  return { candles, rawBody: bodies.join("\n") } as const;
}

/**
 * Highest 1-minute high (or lowest low) of the pool from `fromTs` to `deadlineTs`, for "hits a
 * price" markets.
 */
export async function observeExtreme(network: string, pool: string, fromTs: number, deadlineTs: number, which: "high" | "low"): Promise<TakeObserveResult> {
  const read = await minuteCandles(network, pool, fromTs, deadlineTs);
  if ("error" in read) return { ok: false, reason: read.error! };
  let extreme: number | null = null;
  let decidingPath = "";
  for (const { row: r, path } of read.candles) {
    const v = which === "high" ? r[2] : r[3];
    // Oldest first, so >= keeps the newest candle on a tie, as the newest-first scan did.
    if (extreme === null || (which === "high" ? v >= extreme : v <= extreme)) {
      extreme = v;
      decidingPath = path;
    }
  }
  if (extreme === null) return { ok: false, reason: "no trades between the end of the pre-market and the deadline" };
  // The evidence link is the page holding the deciding candle; the hash covers every page read.
  return { ok: true, obs: { value: extreme, evidenceUrl: PUBLIC_BASE + decidingPath, evidenceHash: sha(read.rawBody), rawBody: read.rawBody } };
}

const good = (n: unknown): n is number => typeof n === "number" && n > 0 && Number.isFinite(n);

/**
 * Which of a trade's two levels the candles (oldest first, [ts, open, high, low, close]) reach
 * first. A long's take profit is above and its stop below; a short's, the other way round. Both
 * are strict, like every line on the site. The value is what the keeper records (through
 * priceFromNumber) and the registry compares with the take profit: the deciding candle's high or
 * low, or if neither level traded the last close, held inside that candle's range. A price within
 * a hair of a level is compared through that same conversion, so what is decided here is what the
 * chain decides. A missing, zero or infinite field is bad data: it is never a touch, and the
 * candle's other fields still count.
 */
export function firstTouch(rows: number[][], side: "long" | "short", takeProfit: Price, stop: Price):
  | { kind: "tp" | "stop" | "neither"; value: number; index: number }
  | { kind: "both"; index: number }
  | null {
  const tpNum = Number(formatPrice(takeProfit));
  const stopNum = Number(formatPrice(stop));
  // Plain float comparison, except within 1e-9 of the level, where rounding could decide it.
  const past = (n: number, level: Price, levelNum: number, dir: "above" | "below") => {
    if (!good(n)) return false;
    if (Math.abs(n - levelNum) > levelNum * 1e-9) return dir === "above" ? n > levelNum : n < levelNum;
    const p = priceFromNumber(n);
    return dir === "above" ? priceGt(p, level) : priceGt(level, p);
  };
  const [tpDir, stopDir] = side === "long" ? (["above", "below"] as const) : (["below", "above"] as const);
  let last: { value: number; index: number } | null = null;
  for (let i = 0; i < rows.length; i++) {
    const [, , high, low, close] = rows[i];
    const tpField = side === "long" ? high : low;
    const stopField = side === "long" ? low : high;
    const tp = past(tpField, takeProfit, tpNum, tpDir);
    const sl = past(stopField, stop, stopNum, stopDir);
    if (tp && sl) return { kind: "both", index: i };
    if (tp) return { kind: "tp", value: tpField, index: i };
    if (sl) return { kind: "stop", value: stopField, index: i };
    if (good(close)) {
      // A close outside its own candle's range is bad data; never let it pass a level no wick did.
      const bounded = side === "long" ? (good(high) ? Math.min(close, high) : close) : good(low) ? Math.max(close, low) : close;
      last = { value: bounded, index: i };
    }
  }
  return last && { kind: "neither", ...last };
}

/** A posted trade: take profit before stop, over the live period. */
export async function observeTrade(network: string, pool: string, fromTs: number, deadlineTs: number, side: "long" | "short", takeProfit: Price, stop: Price, now: number): Promise<TakeObserveResult> {
  const read = await minuteCandles(network, pool, fromTs, deadlineTs);
  if ("error" in read) return { ok: false, reason: read.error! };
  const candles = read.candles;
  const hit = firstTouch(candles.map((c) => c.row), side, takeProfit, stop);
  if (!hit) return { ok: false, reason: "no trades between the end of the pre-market and the deadline" };
  const at = candles[hit.index];
  // A decision resting on the deadline's last minute, or on "neither", waits: CoinGecko can publish
  // that minute late, or still be filling it in, and it may hold the touch. Earlier candles are
  // complete. A minute with no trades never gets a candle, so the wait is bounded.
  const lastMinute = hit.kind === "neither" || at.row[0] >= deadlineTs - 60;
  if (lastMinute && now < deadlineTs + NEITHER_WAIT_SECS) {
    return { ok: false, reason: "waiting for the deadline's last minute to be complete on CoinGecko" };
  }
  if (hit.kind === "both") {
    return { ok: false, final: true, reason: `the ${new Date(at.row[0] * 1000).toISOString().slice(0, 16)} candle crossed both the take profit and the stop` };
  }
  // A stop is recorded on its own losing side of the take profit, so the registry says No.
  return { ok: true, obs: { value: hit.value, evidenceUrl: PUBLIC_BASE + at.path, evidenceHash: sha(read.rawBody), rawBody: read.rawBody } };
}

/** CoinGecko's Fear and Greed index for the UTC day that ends at `deadlineTs`. Published the next morning. */
export async function observeFearGreed(deadlineTs: number): Promise<TakeObserveResult> {
  const path = `/global/fear_and_greed_chart?days=30`;
  // The index updates once a day, so one read per 15 minutes is plenty while a market waits on it.
  const raw = await cached(`keeper:fng`, 900, () => getMain(path));
  const day = (deadlineTs - 86400) * 1000;
  const point = (JSON.parse(raw)?.fear_and_greed as [number, number, string][] | undefined)?.find((p) => p[0] === day);
  if (!point) return { ok: false, reason: `the index for ${new Date(day).toISOString().slice(0, 10)} is not published yet` };
  return { ok: true, obs: { value: point[1], evidenceUrl: MAIN + path, evidenceHash: sha(raw), rawBody: raw } };
}

/** A coin's USD price at `ts`: the first CoinGecko point at or after it, at most 65 minutes later. */
async function coinPriceAt(id: string, ts: number) {
  // For a past window CoinGecko returns hourly points (checked: a 70-minute range three days back
  // came back with one point). Taking the first point at or after `ts`, never one before it, means
  // no one can place a pre-market order already knowing part of the race.
  const path = `/coins/${id}/market_chart/range?vs_currency=usd&from=${ts - 600}&to=${ts + 4200}`;
  const raw = await getMain(path);
  const points = (JSON.parse(raw)?.prices as [number, number][] | undefined) ?? [];
  const after = points.filter((p) => p[0] >= ts * 1000 && p[0] <= (ts + 3900) * 1000).sort((a, b) => a[0] - b[0])[0];
  return { price: after?.[1] ?? null, raw, path };
}

/**
 * Relative performance: (A at the deadline / A at the start) / (B at the deadline / B at the
 * start). Above 1 means A did better. Uses CoinGecko's aggregated coin prices, not one pool.
 */
export async function observeRelative(pair: string, fromTs: number, deadlineTs: number): Promise<TakeObserveResult> {
  const [a, b] = pair.split(",");
  const reads = await Promise.all([coinPriceAt(a, fromTs), coinPriceAt(a, deadlineTs), coinPriceAt(b, fromTs), coinPriceAt(b, deadlineTs)]);
  const missing = reads.find((r) => r.price === null);
  if (missing) return { ok: false, reason: `no CoinGecko price yet for ${missing.path.split("/")[2]} near the needed time` };
  const [a0, a1, b0, b1] = reads.map((r) => r.price!);
  const rawBody = reads.map((r) => r.raw).join("\n");
  return {
    ok: true,
    // One of the four hashed reads (coin A around the deadline); the others differ only in id and time.
    obs: { value: a1 / a0 / (b1 / b0), evidenceUrl: PUBLIC_MAIN + reads[1].path, evidenceHash: sha(rawBody), rawBody },
  };
}
