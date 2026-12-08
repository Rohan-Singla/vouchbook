import { usdNum } from "./format";

import type { CallKind, CallSummary, LoggedCall } from "@backtake/shared";
export type { CallKind, CallSummary, LoggedCall } from "@backtake/shared";

/** How each kind reads in a sentence, and how it is explained in the form. */
export const KINDS: { kind: CallKind; verb: string; help: string }[] = [
  { kind: "hit-high", verb: "hits", help: "Trades at or above the price at any point before the deadline" },
  { kind: "hit-low", verb: "drops to", help: "Trades at or below the price at any point before the deadline" },
  { kind: "above", verb: "closes above", help: "Is above the price at the deadline itself" },
  { kind: "below", verb: "closes below", help: "Is below the price at the deadline itself" },
];
export const verbOf = (k: CallKind) => KINDS.find((x) => x.kind === k)!.verb;

/** "SOL hits $300" */
export const callText = (c: Pick<LoggedCall, "asset" | "kind" | "target">) => `${c.asset} ${verbOf(c.kind)} ${usdNum(c.target)}`;

/** The move the call asked for from the price when it was posted, "+42%". */
export function moveText(c: Pick<LoggedCall, "target" | "priceThen">): string | null {
  if (!c.priceThen) return null;
  const m = c.target / c.priceThen - 1;
  return `${m >= 0 ? "+" : ""}${Math.round(m * 100)}%`;
}

export async function fetchCreatorCalls(handle: string, base = ""): Promise<{ calls: LoggedCall[]; summary: CallSummary; pending: number; minScored: number } | null> {
  const res = await fetch(`${base}/api/calls?handle=${encodeURIComponent(handle)}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  return res.ok ? res.json() : null;
}
