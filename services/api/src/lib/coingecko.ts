
import { cached } from "@backtake/db";

// Server-only: the key must never reach the browser (a leaked key disqualifies a Long Tail entry).
const KEY = process.env.COINGECKO_API_KEY;
const BASE = KEY ? "https://pro-api.coingecko.com/api/v3/onchain" : "https://api.geckoterminal.com/api/v2";

/**
 * CoinGecko on-chain API, cached in Valkey for `ttlSecs` (shared by every API instance, so a busy
 * page costs one upstream call per TTL, not one per viewer).
 */
export const cg = (path: string, ttlSecs = 60) => cached(`cg:${path}`, ttlSecs, () => cgFetch(path));

async function cgFetch(path: string): Promise<unknown> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { accept: "application/json", ...(KEY ? { "x-cg-pro-api-key": KEY } : {}) },
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  return res.json();
}

/** CoinGecko's main API (news, global data, coin prices). These need the paid key. */
export const cgMain = (path: string, ttlSecs = 60) => cached(`cgm:${path}`, ttlSecs, () => cgMainFetch(path));

async function cgMainFetch(path: string): Promise<unknown> {
  if (!KEY) throw new Error("this needs a CoinGecko API key");
  const res = await fetch(`https://pro-api.coingecko.com/api/v3${path}`, {
    headers: { accept: "application/json", "x-cg-pro-api-key": KEY },
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  return res.json();
}

export const safeSegment = (s: string) => /^[A-Za-z0-9_-]{1,64}$/.test(s);

/** CoinGecko ids for the coins people call most, so they need no search. */
const IDS: Record<string, string> = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana", JUP: "jupiter-exchange-solana", BONK: "bonk", WIF: "dogwifcoin", HYPE: "hyperliquid" };

/** The coin's CoinGecko id and live USD price, or null when CoinGecko does not know the ticker. */
export async function coinOf(symbol: string): Promise<{ id: string; usd: number } | null> {
  let id = IDS[symbol];
  if (!id) {
    const found = (await cgMain(`/search?query=${encodeURIComponent(symbol)}`, 86400)) as {
      coins?: { id: string; symbol: string; market_cap_rank: number | null }[];
    };
    // The best-ranked coin with exactly this ticker; tickers are not unique.
    const match = (found.coins ?? [])
      .filter((c) => c.symbol.toUpperCase() === symbol && c.market_cap_rank)
      .sort((a, b) => a.market_cap_rank! - b.market_cap_rank!)[0];
    if (!match) return null;
    id = match.id;
  }
  const p = (await cgMain(`/simple/price?ids=${id}&vs_currencies=usd`, 300)) as Record<string, { usd?: number }>;
  const usd = p[id]?.usd;
  return usd ? { id, usd } : null;
}

const HOUR = 3600;
/** CoinGecko's per-request limits on /ohlc/range: 31 days of hourly candles, 180 of daily. */
export const HOURLY_MAX = 31 * 86400;
const DAILY_MAX = 180 * 86400;
/**
 * Recent candles can still arrive or be revised; a window that ended longer ago than this is
 * treated as final and cached for a day. Longer than the scorer's settle delay, so a response
 * fetched before the last candle landed is never frozen.
 */
const FINAL_AFTER_SECS = 6 * HOUR;
const ttlFor = (to: number) => (to < Date.now() / 1000 - FINAL_AFTER_SECS ? 86400 : 120);

/**
 * [ts, open, high, low, close] candles covering [from, to], stamped with each candle's close time
 * (CoinGecko's docs). Hourly windows must fit in HOURLY_MAX; daily ones are fetched 180 days at a
 * time.
 */
export async function candles(coinId: string, from: number, to: number, interval: "hourly" | "daily"): Promise<number[][]> {
  const step = interval === "hourly" ? HOURLY_MAX : DAILY_MAX;
  const out: number[][] = [];
  for (let a = from; a < to; a += step) {
    const b = Math.min(to, a + step);
    const rows = (await cgMain(`/coins/${coinId}/ohlc/range?vs_currency=usd&from=${a}&to=${b}&interval=${interval}`, ttlFor(b))) as number[][];
    out.push(...rows);
  }
  return out;
}

/** The USD price nearest `ts`. A four-hour window comes back hourly however old it is. */
export async function priceAt(coinId: string, ts: number): Promise<number | null> {
  const from = ts - 2 * HOUR;
  const to = ts + 2 * HOUR;
  const b = (await cgMain(`/coins/${coinId}/market_chart/range?vs_currency=usd&from=${from}&to=${to}`, ttlFor(to))) as { prices?: [number, number][] };
  let best: [number, number] | null = null;
  for (const p of b.prices ?? []) if (!best || Math.abs(p[0] / 1000 - ts) < Math.abs(best[0] / 1000 - ts)) best = p;
  return best?.[1] ?? null;
}
