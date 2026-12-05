"use client";
import { useEffect, useRef, useState } from "react";
import { useLive } from "./live";
import type { Take } from "./takes";

export type ActivityKind = "order" | "buy" | "sell" | "redeem" | "claim" | "refund" | "launch" | "resolve" | "void";

/** One thing that happened on a market, decoded from its pm-AMM transactions. */
export interface Activity {
  sig: string;
  ts: number;
  kind: ActivityKind;
  /** Who did it; null for the keeper's launch and resolve. */
  wallet: string | null;
  /** Back = the creator's side. Null when it has no side (claims, refunds). */
  action: "back" | "fade" | null;
  /** mUSDC paid in (order, buy) or out (sell, claim, refund). */
  usdc: number;
  /** Shares bought or sold. */
  shares: number;
}

const FEE = 0.02;

/**
 * Every pre-market order, trade, claim and refund on a take, newest first. The indexer decodes
 * them from chain into ClickHouse; this reads them back through the API, full history, no cap.
 */
export async function fetchActivity(take: Take): Promise<Activity[]> {
  const res = await fetch(`/api/activity?takeId=${take.id}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`activity HTTP ${res.status}`);
  return ((await res.json()) as { activity: Activity[] }).activity;
}

/** Activity for a take, refreshed when the market changes (and every minute as a safety net). */
export function useActivity(take: Take) {
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [error, setError] = useState(false);
  const id = useRef(take.id);
  const runRef = useRef<() => void>(() => {});
  useEffect(() => {
    id.current = take.id;
    setRows(null);
    let live = true;
    const run = async () => {
      try {
        const r = await fetchActivity(take);
        if (live && id.current === take.id) {
          setRows(r);
          setError(false);
        }
      } catch {
        if (live) setError(true);
      }
    };
    run();
    runRef.current = run;
    const t = setInterval(() => document.visibilityState === "visible" && run(), 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [take.id, take.vault.launched]); // eslint-disable-line react-hooks/exhaustive-deps
  useLive(`market:${take.id}`, () => runRef.current());
  return { rows, error };
}

/**
 * The chance the creator is right over time, oldest first: the order split during the pre-market,
 * then each trade's execution price (its fee taken out) on the live market, then the current odds.
 */
export function chanceSeries(take: Take, rows: Activity[], now: number, current: number | null): { ts: number; p: number }[] {
  const pts: { ts: number; p: number }[] = [];
  let back = 0;
  let fade = 0;
  for (const r of [...rows].sort((a, b) => a.ts - b.ts)) {
    if (r.kind === "order") {
      if (r.action === "back") back += r.usdc;
      else fade += r.usdc;
      pts.push({ ts: r.ts, p: back / (back + fade) });
    } else if ((r.kind === "buy" || r.kind === "sell") && r.shares > 0 && r.usdc > 0) {
      const price = r.kind === "buy" ? (r.usdc * (1 - FEE)) / r.shares : r.usdc / (1 - FEE) / r.shares;
      const sideP = Math.min(0.99, Math.max(0.01, price));
      pts.push({ ts: r.ts, p: r.action === "back" ? sideP : 1 - sideP });
    }
  }
  const resolved = rows.find((r) => r.kind === "resolve");
  if (resolved) pts.push({ ts: resolved.ts, p: resolved.action === "back" ? 1 : 0 });
  else if (current !== null && take.phase !== "resolved") pts.push({ ts: Math.min(now, take.tradingEndTs), p: current });
  return pts;
}
