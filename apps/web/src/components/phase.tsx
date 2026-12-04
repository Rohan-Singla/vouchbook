"use client";
import type { Take } from "@/lib/takes";
import { countdown } from "@/lib/format";
import { useNow } from "@/lib/use-takes";

const LABEL: Record<Take["phase"], string> = {
  challenge: "Challenge open",
  launching: "Opening market",
  live: "Live",
  observing: "Price window",
  resolving: "Resolving",
  resolved: "Settled",
  refunded: "Refunded",
  void: "Void",
  cancelled: "Cancelled",
};

/** The next clock that matters for a take, and what happens when it runs out. */
export function nextClock(t: Take): { ts: number; what: string } | null {
  switch (t.phase) {
    case "challenge":
      return { ts: t.commitEndTs, what: "challenge closes" };
    case "live":
      return { ts: t.tradingEndTs, what: "trading closes" };
    case "observing":
      return { ts: t.deadlineTs, what: "deadline" };
    default:
      return null;
  }
}

/** Colour per phase: gold for the challenge, green while trading, sky for the price window. */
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

export function PhaseLine({ take, compact = false }: { take: Take; compact?: boolean }) {
  const now = useNow();
  const clock = nextClock(take);
  const active = !!clock || take.phase === "launching" || take.phase === "resolving";
  const tone = PHASE_TONE[take.phase];
  return (
    <div className="label flex items-center gap-2">
      {active && <span className={`pulse-dot inline-block size-1.5 rounded-full bg-current ${tone}`} />}
      <span className={active ? tone : undefined}>{LABEL[take.phase]}</span>
      {clock && (
        <span className="num whitespace-nowrap">
          · {compact ? "" : `${clock.what} in `}
          <span className="text-paper">{countdown(clock.ts - now)}</span>
        </span>
      )}
    </div>
  );
}
