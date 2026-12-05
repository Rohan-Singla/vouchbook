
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
