"use client";
import { Info } from "@/components/info";
import type { Take } from "@/lib/takes";
import { countdown } from "@/lib/format";
import { useNow } from "@/lib/use-takes";

export const PHASE_LABEL: Record<Take["phase"], string> = {
  challenge: "Pre-market",
  launching: "Opening",
  live: "Live",
  observing: "Resolving",
  resolving: "Resolving",
  resolved: "Resolved",
  refunded: "Refunded",
  void: "Voided",
  cancelled: "Cancelled",
};

/** The next clock that matters for a take, and what happens when it runs out. */
export function nextClock(t: Take): { ts: number; what: string } | null {
  switch (t.phase) {
    case "challenge":
      return { ts: t.commitEndTs, what: "pre-market ends" };
    case "live":
      return { ts: t.tradingEndTs, what: "trading ends" };
    case "observing":
      return { ts: t.deadlineTs, what: "resolves" };
    default:
      return null;
  }
}

/** Colour per phase: gold for the pre-market, green while trading, sky while resolving. */
export const PHASE_TONE: Record<Take["phase"], string> = {
  challenge: "text-gold",
  launching: "text-gold",
  live: "text-back",
  observing: "text-sky",
  resolving: "text-sky",
  resolved: "text-paper-3",
  refunded: "text-paper-3",
  void: "text-paper-3",
  cancelled: "text-paper-3",
};

/** One or two sentences per phase, for the "i" beside the phase on a market page. */
export const PHASE_HELP: Record<Take["phase"], string> = {
  challenge: "Early orders on both sides set the opening odds. If the market misses its minimum to go live, or one side gets no orders, everyone is refunded in full.",
  launching: "The pre-market is over and the live market is being opened.",
  live: "Anyone can buy or sell Yes and No shares, and the odds move with every trade. Each winning share pays 1 mUSDC.",
  observing: "Trading has stopped while the resolution price is measured, so nobody can trade on a price that is already partly known.",
  resolving: "The deadline has passed. The final price is read from CoinGecko and recorded on chain.",
  resolved: "The outcome is recorded on chain. Winners claim their payout from the trade panel.",
  refunded: "It never went live: the minimum was not met, one side was empty, or the opening odds were outside 1% to 99%. Every pre-market order is returned in full.",
  void: "No usable price came in after the deadline. Pre-market orders are refunded pro rata; live shares get nothing.",
  cancelled: "An admin pulled it during its pre-market. Every order is refunded in full.",
};

export function PhaseLine({ take, compact = false }: { take: Take; compact?: boolean }) {
  const now = useNow();
  const clock = nextClock(take);
  const active = !!clock || take.phase === "launching" || take.phase === "resolving";
  const tone = PHASE_TONE[take.phase];
  return (
    <div className="label flex items-center gap-2">
      {active && <span className={`pulse-dot inline-block size-1.5 rounded-full bg-current ${tone}`} />}
      <span className={active ? tone : undefined}>{PHASE_LABEL[take.phase]}</span>
      {!compact && <Info>{PHASE_HELP[take.phase]}</Info>}
      {clock && (
        <span className="num whitespace-nowrap">
          · {compact ? "" : `${clock.what} in `}
          <span className="text-paper">{countdown(clock.ts - now)}</span>
        </span>
      )}
    </div>
  );
}
