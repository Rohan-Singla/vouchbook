"use client";
import Link from "next/link";
import type { Take } from "@/lib/takes";
import { backOdds } from "@/lib/takes";
import { ago, fullTime, musdc, usd } from "@/lib/format";
import { useNow } from "@/lib/use-takes";
import { OddsBar } from "./odds-bar";
import { PhaseLine } from "./phase";
import { PriceSpark } from "./sparkline";

export function Attribution({ take }: { take: Take }) {
  const now = useNow();
  return (
    <div className="label flex flex-wrap items-center gap-x-2 gap-y-1">
      <Link href={`/creator/${take.handle}`} className="relative z-10 text-paper-2 normal-case tracking-normal hover:text-paper">
        @{take.handle}
      </Link>
      <span>·</span>
      <span title={take.confirmed ? "The creator's wallet signed this market." : "Listed from a public post. The creator has not signed it on-chain."}>
        {take.confirmed ? "creator signed" : "from a public post"}
      </span>
      <span>·</span>
      <span>{ago(take.createdAt, now)}</span>
    </div>
  );
}

export function Contract({ take }: { take: Take }) {
  return (
    <p className="num text-sm text-paper-2">
      {take.asset} <span className="text-paper-3">strictly above</span> <span className="text-paper">{usd(take.threshold)}</span>{" "}
      <span className="text-paper-3">at</span> {fullTime(take.deadlineTs)}
    </p>
  );
}

export function TakeRow({ take }: { take: Take }) {
  const odds = backOdds(take);
  const outcome = take.resolution?.outcome;
  const creatorRight = outcome ? outcome === take.creatorSide : null;
  return (
    <article className="group relative grid grid-cols-1 gap-6 border-b border-rule py-7 md:grid-cols-12">
      {/* Stretched link: the whole row opens the take, while the @handle link stays clickable above it. */}
      <Link href={`/take/${take.id}`} className="absolute inset-0" aria-label={`Open take by @${take.handle}`} />
      <div className="min-w-0 md:col-span-8">
        <Attribution take={take} />
        <blockquote className="mt-3 font-serif text-[28px] italic leading-[1.15] text-paper group-hover:text-paper-2 md:text-[32px]">
          “{take.quote || `${take.asset} above ${usd(take.threshold)}.`}”
        </blockquote>
        <div className="mt-3">
          <Contract take={take} />
        </div>
      </div>
      <div className="flex flex-col justify-end gap-3 md:col-span-4">
        <PriceSpark take={take} />
        {creatorRight === null ? (
          <OddsBar back={odds} />
        ) : (
          <p className={`num text-sm ${creatorRight ? "text-back" : "text-fade"}`}>
            {creatorRight ? "Called it." : "Missed."} Resolved at {usd(take.resolution!.observed)}
          </p>
        )}
        <div className="num flex justify-between text-xs text-paper-3">
          <span>vol {musdc(take.backTotal + take.fadeTotal)}</span>
          <span>{take.vault.commitCount} {take.vault.commitCount === 1 ? "pre-market trader" : "pre-market traders"}</span>
        </div>
        <PhaseLine take={take} />
      </div>
    </article>
  );
}
