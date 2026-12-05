"use client";
import type { Activity } from "@/lib/activity";
import { musdc } from "@/lib/format";
import { quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";
import { formatOdds, useOddsFormat } from "@/lib/prefs";
import { backOdds, sideFor, type Take } from "@/lib/takes";
import { PriceChart } from "./price-chart";
import { FearGreedChart, RelativePanel } from "./kind-charts";
import { OddsFormatPicker } from "./prefs-ui";


/** The chart card: the coin's price against the line, or the index or race the market is on. */
export function MarketCharts({ take }: { take: Take; activity?: Activity[] | null }) {
  return (
    <section className="card p-4 md:p-5">
      {take.kind === "fear-greed" ? <FearGreedChart take={take} /> : take.kind === "outperform" ? <RelativePanel take={take} /> : <PriceChart take={take} />}
    </section>
  );
}

export function OddsBreakdown({ take }: { take: Take }) {
  const [format] = useOddsFormat();
  const odds = backOdds(take);
  const stakeIn = 10;
  if (odds === null || !["challenge", "launching", "live", "observing", "resolving"].includes(take.phase)) return null;

  const rows = (["back", "fade"] as const).map((a) => {
    const p = a === "back" ? odds : 1 - odds;
    const side = sideFor(take, a);
    let pays: number | null = null;
    let note = "";
    if (take.phase === "live" && take.market) {
      try {
        pays = quoteSwap(take.market, side === "yes" ? "usdcToYes" : "usdcToNo", stakeIn * 1e6).out / 1e6;
        note = "shares at 1 mUSDC each, after the 2% fee";
      } catch {
        pays = null;
      }
    } else if (take.phase === "challenge") {
      const mine = a === "back" ? take.backTotal : take.fadeTotal;
      pays = (stakeIn / (mine + stakeIn)) * (take.backTotal + take.fadeTotal + stakeIn);
      note = "your share of the pre-market pool if no one else joins";
    }
    return { a, side, p, pays, note };
  });

  return (
    <section>
      <h2 className="label flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
        <span>Odds {take.phase === "challenge" ? "from pre-market orders" : "from the live market"}</span>
        <OddsFormatPicker />
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {rows.map((r) => (
          <div key={r.a} className="rounded-[4px] border border-rule p-3">
            <p className="label">{r.a === "back" ? "Back" : "Fade"} · {r.side === "yes" ? "Yes" : "No"}</p>
            <p className={`num mt-1 text-2xl ${r.a === "back" ? "text-back" : "text-fade"}`}>{formatOdds(r.p, format)}</p>
            <p className="mt-1 text-xs leading-snug text-paper-3">
              {format === "decimal"
                ? `Win and every 1 mUSDC becomes ${(1 / Math.min(0.99, Math.max(0.01, r.p))).toFixed(2)}: ${stakeIn} pays ${musdc(stakeIn / Math.min(0.99, Math.max(0.01, r.p)))}`
                : format === "percent"
                  ? `The market gives this side a ${Math.round(r.p * 100)}% chance`
                  : `One share costs ${formatOdds(r.p, "price")} and pays $1 if right`}
            </p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="num mt-2 w-full min-w-[520px] text-sm">
          <thead>
            <tr className="label text-left">
              <th className="py-2 font-normal">Side</th>
              <th className={`py-2 text-right font-normal ${format === "price" ? "text-paper" : ""}`}>Price ($)</th>
              <th className={`py-2 text-right font-normal ${format === "percent" ? "text-paper" : ""}`}>Chance (%)</th>
              <th className={`py-2 text-right font-normal ${format === "decimal" ? "text-paper" : ""}`}>Payout (x)</th>
              <th className="py-2 text-right font-normal">{stakeIn} mUSDC pays if right</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {rows.map((r) => (
              <tr key={r.a}>
                <td className="py-3">
                  <span className={r.a === "back" ? "text-back" : "text-fade"}>{r.a === "back" ? "Back" : "Fade"}</span>
                  <span className="text-paper-3"> · {r.side === "yes" ? "Yes" : "No"}</span>
                </td>
                <td className="py-3 text-right">{formatOdds(r.p, "price")}</td>
                <td className="py-3 text-right">{formatOdds(r.p, "percent")}</td>
                <td className="py-3 text-right">{formatOdds(r.p, "decimal")}</td>
                <td className="py-3 text-right" title={r.note}>
                  {r.pays === null ? <span className="text-paper-3">n/a</span> : <>
                    {musdc(r.pays)} <span className="text-paper-3">({r.pays >= stakeIn ? "+" : ""}{Math.round(((r.pays - stakeIn) / stakeIn) * 100)}%)</span>
                  </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-paper-3">
        Price is what one share costs in dollars (mUSDC); a winning share pays $1. Payout is what every 1 staked returns if right, your stake included.{" "}
        {take.phase === "challenge"
          ? `Pre-market pool: ${musdc(take.backTotal)} backing, ${musdc(take.fadeTotal)} fading.`
          : take.phase === "live"
            ? "Bigger orders move the price, so the last share costs more than the first."
            : ""}
      </p>
    </section>
  );
}
