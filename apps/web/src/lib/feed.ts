"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "./live";

/** Mirrors FeedItem in services/api/src/routes/feed.ts. */
export interface FeedItem {
  id: string;
  sig: string;
  ts: number;
  takeId: number;
  kind: "order" | "buy" | "sell";
  action: "back" | "fade" | null;
  usdc: number;
  wallet: string;
  handle: string;
  asset: string;
}

/** Wait for a burst of updates to settle before refetching. */
const REFETCH_DELAY_MS = 800;

/**
 * The latest trades across every listed market, refetched whenever the projector announces a
 * change, so a trade shows up about a second after it confirms.
 */
export function useFeed() {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/feed", { cache: "no-store" });
      if (res.ok) setItems(((await res.json()) as { feed: FeedItem[] }).feed);
    } catch {
      // keep what is on screen; the next update retries
    }
  }, []);
  useEffect(() => {
    load();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);
  useLive("markets", () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, REFETCH_DELAY_MS);
  });
  return items;
}

/** "backed", "bought Fade on": what a trade did, in words. */
export const verbOf = (t: Pick<FeedItem, "kind" | "action">) => {
  const side = t.action === "fade" ? "Fade" : "Back";
  if (t.kind === "order") return t.action === "fade" ? "faded" : "backed";
  return t.kind === "buy" ? `bought ${side} on` : `sold ${side} on`;
};
