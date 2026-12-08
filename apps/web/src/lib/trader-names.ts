"use client";
import { useSyncExternalStore } from "react";
import type { TraderName } from "@backtake/shared";

type Names = Record<string, TraderName>;

/** One copy for the whole page: every row that shows a trader reads the same map. */
let names: Names = {};
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Re-read the opted-in handles (after this user turns theirs on or off). */
export async function reloadTraderNames() {
  try {
    const res = await fetch("/api/trader-names", { cache: "no-store" });
    if (res.ok) names = ((await res.json()) as { names: Names }).names ?? {};
  } catch {
    // Keep the last map: wallets show as addresses until the next load.
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  loaded ??= reloadTraderNames();
  return () => listeners.delete(l);
};

/** Wallet to the X handle its owner chose to show; wallets that did not opt in are absent. */
export const useTraderNames = () => useSyncExternalStore(subscribe, () => names, () => names);
