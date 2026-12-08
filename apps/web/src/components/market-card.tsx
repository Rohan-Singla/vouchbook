"use client";
import { marketPath } from "@/lib/market-path";
import Link from "next/link";
import { relativeSymbols } from "@backtake/shared";
import { backOdds, isFast, questionOf, type Take } from "@/lib/takes";
import { musdc, shortTime, usd } from "@/lib/format";
import { formatOdds, useOddsFormat } from "@/lib/prefs";
import { canonicalToken, MAJORS } from "@/lib/palette";
import { BookmarkButton } from "./prefs-ui";
import { AssetBadge } from "./asset-badge";
import { nextClock, PHASE_LABEL, PHASE_TONE } from "./phase";
import { cleanQuote, countdown } from "@/lib/format";
import { useNow } from "@/lib/use-takes";
import { CreatorLine } from "./creator-chip";

const TRADING: Take["phase"][] = ["challenge", "live"];
const compactNum = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
const volume = (t: Take) => t.backTotal + t.fadeTotal;

/**
 * A market in the grid, laid out like a prediction-market card: the question, the Yes chance,
 * one button per outcome, then the clock, volume and coin. Who made the call sits under the
 * question, and the outcome they picked is tagged on its button.
 */
export function MarketCard({ take, featured = false }: { take: Take; takes?: Take[]; featured?: boolean }) {
  const [format] = useOddsFormat();
  const creatorP = backOdds(take);
  const yesP = creatorP === null ? null : take.creatorSide === "yes" ? creatorP : 1 - creatorP;
  const outcome = take.resolution?.outcome;
  const question = questionOf(take, usd, shortTime);
  const race = take.kind === "outperform" ? relativeSymbols(take.asset) : null;
  // Outperforms reads better as the two coins than as Yes and No.
  const labels = race ? [race.a, race.b] : ["Yes", "No"];
  const sym = canonicalToken(race ? race.a : take.asset);
  const coin = take.kind === "fear-greed" ? "Fear & Greed" : (MAJORS.find((m) => m.sym === sym)?.name ?? sym);
  const sideOf = (s: "yes" | "no") => (s === take.creatorSide ? "back" : "fade");

  return (
    <article className="group relative flex w-full flex-col rounded-[12px] border border-rule bg-ink-2 p-4 transition-[border-color,transform] duration-200 ease-out hover:border-paper-3 motion-safe:hover:-translate-y-0.5">
      <Link href={marketPath(take)} className="absolute inset-0 z-0 rounded-[12px]" aria-label={question} />

      <div className="flex items-start gap-3">
        <span className="overflow-hidden rounded-[8px]">
          <AssetBadge take={take} size={40} />
        </span>
        <h3 className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-paper">{question}</h3>
        <Gauge p={outcome ? (outcome === "yes" ? 1 : 0) : yesP} label={race ? race.a : "chance"} />
      </div>

      <div className="relative z-10 mt-3 flex min-w-0 items-center gap-2">
        <CreatorLine take={take} />
        <span className="shrink-0 text-xs text-paper-3">says {take.creatorSide === "yes" ? labels[0] : labels[1]}</span>
      </div>
      {/* The creator's own words: the reason this market exists. */}
      {cleanQuote(take.quote) && <p className="mt-2 line-clamp-2 font-serif text-[16px] italic leading-snug text-paper-2">&ldquo;{cleanQuote(take.quote)}&rdquo;</p>}

      <div className="relative z-10 mt-4">
        {outcome ? (
          <div className="flex items-center justify-between rounded-[8px] bg-ink-3 px-3 py-2.5 text-sm">
            <span className="text-paper-2">
              Resolved <span className={outcome === "yes" ? "text-up" : "text-down"}>{outcome === "yes" ? labels[0] : labels[1]}</span>
            </span>
            <span className="text-xs text-paper-3">
              @{take.handle} {outcome === take.creatorSide ? "called it" : "missed"}
            </span>
          </div>
        ) : TRADING.includes(take.phase) ? (
          <div className="grid grid-cols-2 gap-2">
            {(["yes", "no"] as const).map((s, i) => {
              const p = yesP === null ? null : s === "yes" ? yesP : 1 - yesP;
              const mine = s === take.creatorSide;
              return (
                <Link
                  key={s}
                  href={`${marketPath(take)}?side=${sideOf(s)}`}
                  title={mine ? `@${take.handle} picked ${labels[i]}` : undefined}
                  className={`flex items-center justify-center gap-1.5 rounded-[8px] py-2.5 text-sm font-medium transition-colors ${
                    s === "yes" ? "bg-up/15 text-up hover:bg-up/25" : "bg-down/15 text-down hover:bg-down/25"
                  }`}
                >
                  {labels[i]}
                  {p !== null && <span className="num opacity-75">{formatOdds(p, format)}</span>}
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="rounded-[8px] bg-ink-3 px-3 py-2.5 text-sm text-paper-2">
            {take.phase === "refunded" || take.phase === "cancelled" ? "Refunded: every order gets its money back" : take.phase === "void" ? "Voided: no usable price" : "Trading closed, result soon"}
          </p>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 text-xs text-paper-3">
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
          <Status take={take} />
          <span>·</span>
          <span className="num shrink-0" title={musdc(volume(take))}>
            ${compactNum(volume(take))} Vol.
          </span>
          <span>·</span>
          <span className="truncate">{coin}</span>
          {featured && <span className="shrink-0">· Featured</span>}
          {isFast(take) && <span className="shrink-0 text-gold">· Fast</span>}
        </span>
        <span className="relative z-10 shrink-0">
          <BookmarkButton id={take.id} />
        </span>
      </div>
    </article>
  );
}

/** "● Live 6h 23m": the phase and its next clock, short enough for a card footer. */
function Status({ take }: { take: Take }) {
  const now = useNow();
  const clock = nextClock(take);
  const tone = PHASE_TONE[take.phase];
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {clock && <span className={`pulse-dot size-1.5 rounded-full bg-current ${tone}`} />}
      <span className={clock ? tone : undefined}>{PHASE_LABEL[take.phase]}</span>
      {clock && <span className="num text-paper-2">{countdown(clock.ts - now)}</span>}
    </span>
  );
}

/** Half-circle meter for the Yes chance, the way prediction markets show a binary market. */
function Gauge({ p, label }: { p: number | null; label: string }) {
  const v = p ?? 0.5;
  const len = Math.PI * 22;
  const tone = p === null ? "stroke-paper-3" : v >= 0.5 ? "stroke-up" : "stroke-down";
  return (
    <div className="w-[56px] shrink-0 text-center" aria-label={`${Math.round(v * 100)}% ${label}`}>
      <svg viewBox="0 0 54 30" className="block w-full" aria-hidden>
        <path d="M5,27 A22,22 0 0 1 49,27" fill="none" strokeWidth={4} strokeLinecap="round" className="stroke-ink-3" />
        {v > 0.02 && <path d="M5,27 A22,22 0 0 1 49,27" fill="none" strokeWidth={4} strokeLinecap="round" className={tone} strokeDasharray={`${len * v} ${len}`} />}
      </svg>
      <p className="num -mt-3 text-[15px] leading-none text-paper">{p === null ? "50%" : v < 0.01 ? "<1%" : v > 0.99 ? ">99%" : `${Math.round(v * 100)}%`}</p>
      <p className="mt-0.5 text-[10px] text-paper-3">{label}</p>
    </div>
  );
}
