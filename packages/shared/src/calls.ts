/** A price call a creator made on X, logged by someone and approved by an admin (see /log). */

/** hit-high and hit-low count a touch before the deadline; above and below read the deadline price. */
export type CallKind = "hit-high" | "hit-low" | "above" | "below";
export const CALL_KINDS: CallKind[] = ["hit-high", "hit-low", "above", "below"];

export interface LoggedCall {
  id: number;
  handle: string;
  url: string;
  text: string;
  postedAt: number;
  asset: string;
  kind: CallKind;
  target: number;
  deadlineTs: number;
  priceThen: number | null;
  tone: "serious" | "joke";
  result: "hit" | "miss" | null;
  priceEnd: number | null;
}

export interface CallSummary {
  logged: number;
  open: number;
  scored: number;
  hits: number;
  /** null until enough serious calls are scored. */
  hitRate: number | null;
  /** Ids of the boldest call that came true and the boldest that did not. */
  best: number | null;
  worst: number | null;
}

/** A deadline further than this from the post is not a call anyone will remember to check. */
export const CALL_MAX_HORIZON_SECS = 2 * 365 * 86400;

/** Further than this from the price at posting, a "price" is a market cap, a typo or another coin. */
export const CALL_MIN_RATIO = 0.05;
export const CALL_MAX_RATIO = 50;

/**
 * Why a reading of a call cannot be right, or null. A touch call already true when posted would
 * score at once, so "hits" needs a price above the one at posting and "drops to" one below.
 */
export function callProblem(kind: CallKind, target: number, priceThen: number | null): string | null {
  if (!priceThen) return null;
  const r = target / priceThen;
  if (r < CALL_MIN_RATIO || r > CALL_MAX_RATIO) return "that price is far from where the coin traded when posted; check the coin and the number";
  if (kind === "hit-high" && target <= priceThen) return "the coin was already above that price when posted; did the call say it drops to it, or closes above it?";
  if (kind === "hit-low" && target >= priceThen) return "the coin was already below that price when posted; did the call say it hits it, or closes below it?";
  return null;
}

const HOUR = 3600;
/**
 * Calls are scored on CoinGecko's hourly candles, so a deadline is moved up to the next whole hour
 * (a touch in the last partial hour still counts). Returns the deadline to store, or why it cannot
 * be scored: a touch call needs at least one whole hour that starts after the post.
 */
export function callDeadline(kind: CallKind, postedAt: number, deadline: number): { deadline: number } | { problem: string } {
  const snapped = Math.ceil(deadline / HOUR) * HOUR;
  if (!(snapped > postedAt)) return { problem: "the deadline must be after the post" };
  if (snapped - postedAt > CALL_MAX_HORIZON_SECS) return { problem: "pick a deadline within two years of the post" };
  const firstWholeHourEnds = Math.ceil(postedAt / HOUR) * HOUR + HOUR;
  if ((kind === "hit-high" || kind === "hit-low") && snapped < firstWholeHourEnds) return { problem: "that is too soon after the post to check on hourly prices; give it at least two hours" };
  return { deadline: snapped };
}
