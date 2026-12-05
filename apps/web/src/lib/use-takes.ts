"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLive } from "./live";
import { atTime, fetchTakes, type Take } from "./takes";

// Live updates come over the WebSocket; the poll is only a safety net for a dropped socket.
const POLL_MS = 60_000;

/** All takes, refreshed when the projector reports a change, and every minute regardless. */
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

  // A burst of trades sends a burst of updates; one refetch per half second is enough.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLive("markets", () => {
    pending.current ??= setTimeout(() => {
      pending.current = null;
      refresh();
    }, 500);
  });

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
