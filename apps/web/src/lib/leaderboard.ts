"use client";
import { useEffect, useRef, useState } from "react";
import { useLive } from "./live";

/** Mirrors CreatorScore in services/api/src/lib/scores.ts. */
export interface CreatorScore {
  handle: string;
  calls: number;
  open: number;
  settled: number;
  called: number;
  hitRate: number | null;
  volume: number;
  backers: { wallets: number; spent: number; net: number };
  faders: { wallets: number; spent: number; net: number };
  avgConfidence: number | null;
  lastCallAt: number;
}

export interface TraderScore {
  wallet: string;
  markets: number;
  won: number;
  spent: number;
  pnl: number;
}

/**
 * Scores computed by the API from every order, trade, claim and refund (ClickHouse) and each
 * market's outcome (Postgres). Refetched when any market changes.
 */
export function useLeaderboard(handle?: string) {
  const [data, setData] = useState<{ creators: CreatorScore[]; traders: TraderScore[]; creator: CreatorScore | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Every trade on any market is a live update. Refetch once per burst, after the API's 15s scores
  // cache has turned over, so the refetch sees the change rather than the entry from before it.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLive("markets", () => {
    pending.current ??= setTimeout(() => {
      pending.current = null;
      setTick((t) => t + 1);
    }, 16_000);
  });
  useEffect(() => () => clearTimeout(pending.current ?? undefined), []);
  useEffect(() => {
    let live = true;
    fetch(handle ? `/api/leaderboard?handle=${encodeURIComponent(handle)}` : "/api/leaderboard")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((b) => live && (setData({ creators: b.creators ?? [], traders: b.traders ?? [], creator: b.creator ?? null }), setError(null)))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [handle, tick]);
  return { data, error, loading: !data && !error };
}
