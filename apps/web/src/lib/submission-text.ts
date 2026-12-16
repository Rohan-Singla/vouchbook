import { formatPrice, isTrade, parsePrice, questionText, type MarketKind } from "@backtake/shared";
import { shortTime } from "./format";

/** A submission (any market type) as the question its market will ask. A trade's stop is in `upper`. */
export function submissionQuestion(s: { kind?: MarketKind; asset: string; pool: string; above: string; upper?: string; deadlineTs: number }) {
  try {
    return questionText(
      { kind: s.kind ?? "above", asset: s.asset, pool: s.pool, threshold: parsePrice(s.above), upper: s.upper ? parsePrice(s.upper) : null, stop: isTrade(s.kind ?? "above") && s.upper ? parsePrice(s.upper) : null, deadlineTs: s.deadlineTs },
      (p) => `$${formatPrice(p)}`,
      shortTime,
    );
  } catch {
    return `Will ${s.asset} be above $${s.above} on ${shortTime(s.deadlineTs)}?`;
  }
}
