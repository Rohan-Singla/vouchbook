"use client";
import Link from "next/link";
import { relativeSymbols } from "@backtake/shared";
import { backOdds, questionOf, type Take } from "@/lib/takes";
import { musdc, shortTime, usd } from "@/lib/format";
import { formatOdds, useOddsFormat } from "@/lib/prefs";
import { canonicalToken, COIN_COLOR, KIND_COLOR } from "@/lib/palette";
import { BookmarkButton } from "./prefs-ui";
import { AssetBadge } from "./asset-badge";
import { PhaseLine } from "./phase";
import { CreatorLine } from "./creator-chip";

const TRADING: Take["phase"][] = ["challenge", "live"];
const compactNum = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));

/**
 * A market in the grid, laid out like a prediction-market card: the question, the Yes chance,
 * one button per outcome, then volume, coin and clock. Who made the call sits under the question,
 * and the outcome they picked is marked on its button.
 */
export function MarketCard({ take, takes, featured = false }: { take: Take; takes?: Take[]; featured?: boolean }) {
  const [format] = useOddsFormat();
  const creatorP = backOdds(take);
  const yesP = creatorP === null ? null : take.creatorSide === "yes" ? creatorP : 1 - creatorP;
  const outcome = take.resolution?.outcome;
  const question = questionOf(take, usd, shortTime);
  const race = take.kind === "outperform" ? relativeSymbols(take.asset) : null;
  // Outperforms reads better as the two coins than as Yes and No.
  const labels = race ? [race.a, race.b] : ["Yes", "No"];
  const coin = take.kind === "fear-greed" ? "Fear & Greed" : canonicalToken(race ? race.a : take.asset);
  const sideOf = (s: "yes" | "no") => (s === take.creatorSide ? "back" : "fade");

  return (
    <article className="card group relative flex flex-col p-4 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-paper-3">
      <Link href={`/take/${take.id}`} className="absolute inset-0 z-0 rounded-[8px]" aria-label={question} />
      {COIN_COLOR[coin] && <span className="absolute inset-x-0 top-0 h-[3px] rounded-t-[8px]" style={{ background: COIN_COLOR[coin] }} aria-hidden />}

      <div className="flex items-start gap-3">
        <AssetBadge take={take} size={40} />
        <h3 className="min-w-0 flex-1 text-[15px] font-medium leading-snug text-paper">{question}</h3>
        <Gauge p={outcome ? (outcome === "yes" ? 1 : 0) : yesP} label={race ? `${race.a} wins` : "chance"} />
      </div>

      <div className="relative z-10 mt-3 flex min-w-0 items-center gap-2">
        <CreatorLine take={take} />
        <span className={`label shrink-0 ${take.creatorSide === "yes" ? "text-up" : "text-down"}`}>says {take.creatorSide === "yes" ? labels[0] : labels[1]}</span>
      </div>

      <div className="relative z-10 mt-4">
        {outcome ? (
          <div className="flex items-center justify-between rounded-[4px] bg-ink-3 px-3 py-2.5 text-sm">
            <span>
              Resolved <span className={outcome === "yes" ? "text-up" : "text-down"}>{outcome === "yes" ? labels[0] : labels[1]}</span>
            </span>
            <span className={`label ${outcome === take.creatorSide ? "text-back" : "text-fade"}`}>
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
                  href={`/take/${take.id}?side=${sideOf(s)}`}
                  className={`relative flex items-center justify-center gap-1.5 rounded-[4px] py-2.5 text-sm font-semibold transition-colors ${
                    s === "yes" ? "bg-up/15 text-up hover:bg-up hover:text-on-accent" : "bg-down/15 text-down hover:bg-down hover:text-on-accent"
                  }`}
                >
                  {labels[i]}
                  {p !== null && <span className="num font-normal opacity-80">{formatOdds(p, format)}</span>}
                  {mine && (
                    <span className="absolute -top-2 right-2 rounded-[3px] border border-rule bg-ink-2 px-1 text-[10px] font-normal text-paper-2" title={`@${take.handle} picked this`}>
                      @{take.handle}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="rounded-[4px] bg-ink-3 px-3 py-2.5 text-sm text-paper-2">
            {take.phase === "refunded" || take.phase === "cancelled" ? "Refunded: every order gets its money back" : take.phase === "void" ? "Voided: no usable price" : "Trading closed, result soon"}
          </p>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-rule pt-3 text-xs text-paper-3">
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
          {featured && <span className="shrink-0 text-gold" title="Featured">★</span>}
          <span className="num shrink-0" title={musdc(take.backTotal + take.fadeTotal)}>${compactNum(take.backTotal + take.fadeTotal)} Vol.</span>
          <span className="flex min-w-0 items-center gap-1">
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: KIND_COLOR[take.kind] }} />
            <span className="truncate">{coin === "Fear & Greed" ? "F&G" : coin}</span>
          </span>
        </span>
        <span className="relative z-10 flex shrink-0 items-center gap-1">
          <PhaseLine take={take} compact />
          <BookmarkButton id={take.id} />
        </span>
      </div>
    </article>
  );
}

/** Half-circle meter for the Yes chance, the way prediction markets show a binary market. */
function Gauge({ p, label }: { p: number | null; label: string }) {
  const v = p ?? 0.5;
  const r = 22;
  const len = Math.PI * r;
  const tone = p === null ? "stroke-paper-3" : v >= 0.5 ? "stroke-up" : "stroke-down";
  return (
    <div className="relative w-[58px] shrink-0 text-center" aria-label={`${Math.round(v * 100)}% ${label}`}>
      <svg viewBox="0 0 54 30" className="block w-full" aria-hidden>
        <path d="M5,27 A22,22 0 0 1 49,27" fill="none" strokeWidth={5} strokeLinecap="round" className="stroke-ink-3" />
        {v > 0.02 && <path d="M5,27 A22,22 0 0 1 49,27" fill="none" strokeWidth={5} strokeLinecap="round" className={tone} strokeDasharray={`${len * v} ${len}`} />}
      </svg>
      <p className="num -mt-3 text-[15px] leading-none text-paper">{p === null ? "50%" : v < 0.01 ? "<1%" : v > 0.99 ? ">99%" : `${Math.round(v * 100)}%`}</p>
      <p className="mt-0.5 text-[10px] text-paper-3">{label}</p>
    </div>
  );
}
