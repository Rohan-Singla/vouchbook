"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { atTime, fetchTakes, type Take } from "./takes";

const POLL_MS = 15_000;

/** All takes, refreshed every 15s while the tab is visible (public devnet RPC rate-limits hard). */
export function useTakes() {
  const [takes, setTakes] = useState<Take[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setTakes(await fetchTakes());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(() => document.visibilityState === "visible" && refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);

  // Phases move on the clock (challenge closes, trading closes) between chain refreshes.
  const now = useNow();
  const timed = useMemo(() => takes?.map((t) => atTime(t, now)) ?? null, [takes, now]);

  return { takes: timed, error, refresh };
}

/** Re-render every second for countdowns. */
export function useNow(): number {
  // No clock read during server prerender (Next flags it); takes only load in the browser anyway.
  const [now, setNow] = useState(() => (typeof window === "undefined" ? 0 : Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}
