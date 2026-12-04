// Settlement price for a take: CoinGecko on-chain pool OHLCV.
//
// Rule (published on every take): the mean of the 1-minute closes of the take's pool over the
// `observationWindowSecs` ending at the deadline. A minute with no trades has no candle; it takes
// the previous minute's close, since the price did not move. If there is no candle in the window
// or in the 60 minutes before it, the observation is unavailable and the take is not resolved.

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
