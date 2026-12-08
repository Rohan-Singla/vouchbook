"use client";
import { useSyncExternalStore } from "react";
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

// One copy per tab, shared by every component that shows trades (the ticker and the floor both do),
// so an update costs one request however many of them are on the page.
let items: FeedItem[] | null = null;
const subscribers = new Set<() => void>();
let inflight: Promise<void> | null = null;
/** A refetch was asked for while a request was out: that request may predate the trade. */
let stale = false;
let timer: ReturnType<typeof setTimeout> | null = null;

function load(): Promise<void> {
  if (inflight) {
    stale = true;
    return inflight;
  }
  inflight = (async () => {
    try {
      const res = await fetch("/api/feed", { cache: "no-store" });
      if (res.ok) {
        items = ((await res.json()) as { feed: FeedItem[] }).feed;
        subscribers.forEach((f) => f());
      }
    } catch {
      // keep what is on screen; the next update retries
    } finally {
      inflight = null;
      if (stale) {
        stale = false;
        load();
      }
    }
  })();
  return inflight;
}

function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    load();
  }, REFETCH_DELAY_MS);
}

function subscribe(f: () => void) {
  subscribers.add(f);
  if (subscribers.size === 1) load();
  return () => {
    subscribers.delete(f);
  };
}

/**
 * The latest trades across every listed market, refetched whenever the projector announces a
 * change, so a trade shows up about a second after it confirms.
 */
export function useFeed() {
  useLive("markets", schedule);
  return useSyncExternalStore(subscribe, () => items, () => null);
}

/** "backed", "bought Fade on": what a trade did, in words. */
export const verbOf = (t: Pick<FeedItem, "kind" | "action">) => {
  const side = t.action === "fade" ? "Fade" : "Back";
  if (t.kind === "order") return t.action === "fade" ? "faded" : "backed";
  return t.kind === "buy" ? `bought ${side} on` : `sold ${side} on`;
};
