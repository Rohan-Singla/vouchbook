"use client";
import { useEffect, useState } from "react";

export type Closes = [number, number][];
export interface Range {
  label: string;
  timeframe: "minute" | "hour" | "day";
  aggregate: number;
  limit: number;
}

export const RANGES: Range[] = [
  { label: "2H", timeframe: "minute", aggregate: 1, limit: 120 },
  { label: "12H", timeframe: "minute", aggregate: 5, limit: 144 },
  { label: "3D", timeframe: "hour", aggregate: 1, limit: 72 },
  { label: "30D", timeframe: "hour", aggregate: 4, limit: 180 },
];
export const DAY: Range = { label: "24H", timeframe: "minute", aggregate: 15, limit: 96 };

// Feed rows share pools; one in-flight request and a 30s cache per URL keeps CoinGecko calls down.
const cache = new Map<string, { at: number; p: Promise<Closes> }>();

export function loadCloses(network: string, pool: string, range: Range, before?: number): Promise<Closes> {
  const qs = new URLSearchParams({
    network,
    pool,
    timeframe: range.timeframe,
    aggregate: String(range.aggregate),
    limit: String(range.limit),
    ...(before ? { before: String(before) } : {}),
  });
  const url = `/api/candles?${qs}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 30_000) return hit.p;
  const p = fetch(url).then(async (res) => {
    const body = await res.json();
    if (!res.ok) throw new Error(body.error ?? String(res.status));
    return body.closes as Closes;
  });
  cache.set(url, { at: Date.now(), p });
  p.catch(() => cache.delete(url));
  return p;
}

/** Closes for a pool and range; refreshes every `refreshMs` when given (live takes). */
export function useCloses(network: string, pool: string, range: Range, before?: number, refreshMs?: number) {
  const [closes, setCloses] = useState<Closes | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () =>
      loadCloses(network, pool, range, before)
        .then((c) => !stop && (setCloses(c), setError(null)))
        .catch((e: Error) => !stop && setError(e.message));
    setCloses(null);
    load();
    const t = refreshMs ? setInterval(load, refreshMs) : undefined;
    return () => {
      stop = true;
      if (t) clearInterval(t);
    };
  }, [network, pool, range, before, refreshMs]);
  return { closes, error };
}

/** Change from first to last close, as a fraction. */
export const change = (c: Closes) => (c.length > 1 ? c[c.length - 1][1] / c[0][1] - 1 : 0);

/** Price with sensible precision: 2 decimals above $1, 4 significant digits below. */
export const priceText = (n: number) => (n >= 1 ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${n.toPrecision(4)}`);
export const changeText = (f: number) => `${f >= 0 ? "+" : ""}${(f * 100).toFixed(2)}%`;
