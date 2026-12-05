import "server-only";
import { jsonStore } from "./json-store";

/**
 * Admin actions on listed markets. Hiding is ours alone: the market stays on chain and tradable,
 * it just leaves the listings. Cancelling is on-chain: the keeper (which holds the curator key)
 * closes the take as Cancelled, which the registry only allows during the pre-market, and every
 * pre-market order is refunded 1:1 once the pre-market ends without a launch.
 */
export interface Cancel {
  takeId: number;
  reason: string;
  requestedBy: string;
  requestedAt: number;
  status: "pending" | "done" | "failed";
  error?: string;
}

export interface Moderation {
  hidden: { takeId: number; reason: string; by: string; at: number }[];
  cancels: Cancel[];
  /** Markets an admin pinned to the top of the listings. */
  featured: number[];
}

const store = jsonStore<Moderation>("moderation.json", () => ({ hidden: [], cancels: [], featured: [] }));

export const readModeration = async () => {
  const m = await store.read();
  return { ...m, featured: m.featured ?? [] };
};

export const moderate = (fn: (m: Moderation) => void) =>
  store.update((m) => {
    m.featured ??= [];
    fn(m);
  });
