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

export function PhaseLine({ take, compact = false }: { take: Take; compact?: boolean }) {
  const now = useNow();
  const clock = nextClock(take);
  const live = take.phase === "challenge" || take.phase === "live";
  return (
    <div className="label flex items-center gap-2">
      {live && <span className="inline-block size-1.5 rounded-full bg-back" />}
      <span className={live ? "text-paper-2" : undefined}>{LABEL[take.phase]}</span>
      {clock && (
        <span className="num whitespace-nowrap">
          · {compact ? "" : `${clock.what} in `}
          <span className="text-paper">{countdown(clock.ts - now)}</span>
        </span>
      )}
    </div>
  );
}
