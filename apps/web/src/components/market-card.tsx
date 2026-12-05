"use client";
import Link from "next/link";
import { backOdds, questionOf, type Take } from "@/lib/takes";
import { musdc, pct, shortTime, usd } from "@/lib/format";
import { formatOdds, useOddsFormat } from "@/lib/prefs";
import { BookmarkButton } from "./prefs-ui";
import { AssetBadge } from "./asset-badge";
import { PhaseLine } from "./phase";
import { PriceSpark } from "./sparkline";
import { KIND_LABEL, usesPool } from "@backtake/shared";
import { CreatorLine } from "./creator-chip";

/** A market in the grid: question, creator, the odds the creator is right, price, pot, clock. */
export function MarketCard({ take, takes, featured = false }: { take: Take; takes?: Take[]; featured?: boolean }) {
  const odds = backOdds(take);
  const [format] = useOddsFormat();
  const outcome = take.resolution?.outcome;
  const creatorRight = outcome ? outcome === take.creatorSide : null;

  return (
    <article className="card group relative flex flex-col gap-4 p-4 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-back/50">
      <Link href={`/take/${take.id}`} className="absolute inset-0 z-0 rounded-[8px]" aria-label={questionOf(take, usd, shortTime)} />
      <div className="flex items-center justify-between gap-3">
        <CreatorLine take={take} takes={takes} />
        <span className="relative z-10 flex shrink-0 items-center gap-1">
          <span className={`label ${take.creatorSide === "yes" ? "text-back" : "text-fade"}`}>says {take.creatorSide === "yes" ? "Yes" : "No"}</span>
          <BookmarkButton id={take.id} />
        </span>
      </div>
      <div className="flex items-start gap-3">
        <AssetBadge take={take} size={40} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-medium leading-snug text-paper">{questionOf(take, usd, shortTime)}</h3>
        </div>
        <div className="text-right">
          {creatorRight === null ? (
            <>
              <p className={`num text-xl leading-none ${odds === null ? "text-paper" : odds >= 0.5 ? "text-back" : "text-fade"}`}>{odds === null ? "50%" : pct(odds)}</p>
              <p className="label mt-1">chance</p>
            </>
          ) : (
            <p className={`num rounded-[3px] border px-1.5 py-0.5 text-[11px] uppercase tracking-wider ${creatorRight ? "border-back/50 text-back" : "border-fade/50 text-fade"}`}>
              {creatorRight ? "Called it" : "Missed"}
            </p>
          )}
        </div>
      </div>

      {creatorRight === null && odds !== null && (take.phase === "challenge" || take.phase === "live") && (
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          <span className="bg-back" style={{ width: `${odds * 100}%` }} />
          <span className="flex-1 bg-fade" />
        </div>
      )}

      {take.quote && <p className="line-clamp-2 font-serif text-[17px] italic leading-snug text-paper-2">“{take.quote}”</p>}

      {usesPool(take.kind) ? (
        <PriceSpark take={take} />
      ) : (
        <p className="label">{KIND_LABEL[take.kind]} · resolves on CoinGecko data</p>
      )}

      {creatorRight === null && (take.phase === "challenge" || take.phase === "live") && (
        <div className="relative z-10 grid grid-cols-2 gap-2">
          <Link href={`/take/${take.id}?side=back`} className="rounded-[4px] bg-back/15 py-2 text-center text-sm font-semibold text-back transition-colors hover:bg-back hover:text-on-accent">
            Back {odds === null ? "" : formatOdds(odds, format)}
          </Link>
          <Link href={`/take/${take.id}?side=fade`} className="rounded-[4px] bg-fade/15 py-2 text-center text-sm font-semibold text-fade transition-colors hover:bg-fade hover:text-on-accent">
            Fade {odds === null ? "" : formatOdds(1 - odds, format)}
          </Link>
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-rule pt-3">
        <span className="flex min-w-0 items-center gap-2">
          {featured && <span className="label text-gold">★ Featured ·</span>}
          <PhaseLine take={take} compact />
        </span>
        <span className="num shrink-0 text-xs text-paper-3">{musdc(take.backTotal + take.fadeTotal)}</span>
      </div>
    </article>
  );
}
