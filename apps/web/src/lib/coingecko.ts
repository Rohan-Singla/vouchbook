import "server-only";

// Server-only: the key must never reach the browser (a leaked key disqualifies a Long Tail entry).
const KEY = process.env.COINGECKO_API_KEY;
const BASE = KEY ? "https://pro-api.coingecko.com/api/v3/onchain" : "https://api.geckoterminal.com/api/v2";

export async function cg(path: string): Promise<unknown> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { accept: "application/json", ...(KEY ? { "x-cg-pro-api-key": KEY } : {}) },
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  return res.json();
}

export const safeSegment = (s: string) => /^[A-Za-z0-9_-]{1,64}$/.test(s);
