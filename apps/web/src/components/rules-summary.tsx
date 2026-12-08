"use client";
import { yesRule } from "@backtake/shared";
import { fullTime, musdc, shortTime, usd } from "@/lib/format";
import type { Take } from "@/lib/takes";

/**
 * The market's rules in three lines, near the top of the page: what makes it Yes, that anything else
 * is No, and when everyone gets their money back. The full wording is in Rules further down.
 */
export function RulesSummary({ take }: { take: Take }) {
  const yes = yesRule(take, usd, shortTime).replace(/^Yes if /, "");
  const min = Number(take.vault.minTotal.toString()) / 1e6;
  const preMarket = take.phase === "challenge";
  const rows: [string, string, React.ReactNode][] = [
    ["Yes", "text-back", <>if {yes}</>],
    ["No", "text-fade", <>otherwise. Back @{take.handle} = {take.creatorSide === "yes" ? "Yes" : "No"}; fade = {take.creatorSide === "yes" ? "No" : "Yes"}.</>],
    [
      "Refund",
      "text-paper",
      preMarket || take.phase === "launching" ? (
        <>
          every pre-market order comes back if under {musdc(min)} is in{preMarket ? ` by ${fullTime(take.commitEndTs)}` : ""}, one side has no
          orders, or the odds would open below 1% or above 99%. Later, if no usable price exists at the deadline, pre-market orders are refunded pro-rata (shares bought once it is live are not).
        </>
      ) : (
        <>if no usable price exists at the deadline, the market is voided and pre-market orders are refunded pro-rata. Shares bought on the live market are not refunded.</>
      ),
    ],
  ];
  return (
    <section aria-label="How this market resolves" className="mt-4 rounded-[8px] border border-rule bg-ink-2 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="label">How it resolves</h2>
        <a href="#rules" className="text-xs text-paper-3 underline underline-offset-2 hover:text-paper">
          Full rules
        </a>
      </div>
      <dl className="mt-2 space-y-1.5 text-sm leading-snug">
        {rows.map(([k, tone, v]) => (
          <div key={k} className="flex gap-3">
            <dt className={`label w-14 shrink-0 pt-0.5 ${tone}`}>{k}</dt>
            <dd className="text-paper-2">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
