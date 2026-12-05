"use client";
import { useCallback, useSyncExternalStore } from "react";

/**
 * Per-browser conveniences: bookmarked markets and how odds are shown. localStorage only, so they
 * never leave the browser; every read and write tolerates storage being unavailable.
 */
const BOOKMARKS = "vouchbook-bookmarks";
const FORMAT = "vouchbook-odds-format";
const EVENT = "vouchbook-prefs";

export type OddsFormat = "price" | "percent" | "decimal";
export const ODDS_FORMATS: { key: OddsFormat; label: string; example: string }[] = [
  { key: "price", label: "Price in dollars", example: "$0.62" },
  { key: "percent", label: "Chance", example: "62%" },
  { key: "decimal", label: "Decimal payout", example: "1.61x" },
];

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useOddsFormat(): [OddsFormat, (f: OddsFormat) => void] {
  const raw = useSyncExternalStore(subscribe, () => read(FORMAT), () => null);
  const f: OddsFormat = raw === "percent" || raw === "decimal" ? raw : "price";
  return [f, useCallback((next: OddsFormat) => write(FORMAT, next), [])];
}

/**
 * A probability in the chosen format: 0.62 is "$0.62" (what one share costs; a winning share pays $1),
 * "62%", or "1.61x" (what every 1 staked returns if right, stake included).
 */
export function formatOdds(p: number, f: OddsFormat): string {
  const c = Math.min(0.99, Math.max(0.01, p));
  if (f === "percent") return `${Math.round(c * 100)}%`;
  if (f === "decimal") return `${(1 / c).toFixed(2)}x`;
  return `$${c.toFixed(2)}`;
}

export function useBookmarks(): { ids: Set<number>; toggle: (id: number) => void } {
  const raw = useSyncExternalStore(subscribe, () => read(BOOKMARKS) ?? "", () => "");
  const ids = new Set(
    raw
      .split(",")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && raw !== ""),
  );
  const toggle = useCallback((id: number) => {
    const now = new Set((read(BOOKMARKS) ?? "").split(",").filter(Boolean).map(Number));
    if (now.has(id)) now.delete(id);
    else now.add(id);
    write(BOOKMARKS, [...now].join(","));
  }, []);
  return { ids, toggle };
}
