"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { chanceSeries, type Activity } from "@/lib/activity";
import { clockTime, dayLabel, musdc, zoneLabel } from "@/lib/format";
import { quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";
import { formatOdds, useOddsFormat } from "@/lib/prefs";
import { backOdds, sideFor, type Take } from "@/lib/takes";
import { useNow } from "@/lib/use-takes";
import { PriceChart } from "./price-chart";
import { FearGreedChart, RelativePanel } from "./kind-charts";
import { OddsFormatPicker } from "./prefs-ui";

const H = 220;
const PAD = { l: 8, r: 44, t: 12, b: 24 };

/** The chart card: chance the creator is right over time, or the token's price against the line. */
export function MarketCharts({ take, activity }: { take: Take; activity: Activity[] | null }) {
  const [view, setView] = useState<"chance" | "price">("chance");
  return (
    <section className="card p-4 md:p-5">
      <div className="mb-4 flex gap-1 border-b border-rule pb-3" role="tablist">
        {(
          [
            ["chance", "Chance"],
            ["price", take.kind === "fear-greed" ? "Fear & Greed" : take.kind === "outperform" ? "Race" : `${take.asset} price`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={view === k}
            onClick={() => setView(k)}
            className={`rounded-[3px] px-3 py-1.5 text-sm ${view === k ? "bg-ink-3 text-paper" : "text-paper-3 hover:text-paper-2"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "chance" ? (
        <ChanceChart take={take} activity={activity} />
      ) : take.kind === "fear-greed" ? (
        <FearGreedChart take={take} />
      ) : take.kind === "outperform" ? (
        <RelativePanel take={take} />
      ) : (
        <PriceChart take={take} />
      )}
    </section>
  );
}

function ChanceChart({ take, activity }: { take: Take; activity: Activity[] | null }) {
  const now = useNow();
  const odds = backOdds(take);
  const pts = useMemo(() => (activity ? chanceSeries(take, activity, now, odds) : null), [activity, take, odds, Math.floor(now / 30)]); // eslint-disable-line react-hooks/exhaustive-deps

  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    if (!pts || pts.length === 0) return null;
    const t0 = Math.min(pts[0].ts, take.createdAt);
    const t1 = Math.max(pts[pts.length - 1].ts, t0 + 60);
    const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (p: number) => PAD.t + (1 - p) * (H - PAD.t - PAD.b);
    // A step line: the chance holds until the next order or trade moves it.
    let d = `M${x(t0).toFixed(1)},${y(pts[0].p).toFixed(1)}`;
    for (const pt of pts) d += `H${x(pt.ts).toFixed(1)}V${y(pt.p).toFixed(1)}`;
    d += `H${x(t1).toFixed(1)}`;
    return { x, y, d, area: `${d}V${H - PAD.b}H${x(t0).toFixed(1)}Z`, t0, t1 };
  }, [pts, W, take.createdAt]);

  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const onMove = (e: React.PointerEvent) => {
    if (!g || !pts || !svgRef.current) return;
    const box = svgRef.current.getBoundingClientRect();
    const t = g.t0 + (((e.clientX - box.left) / box.width) * W - PAD.l) / (W - PAD.l - PAD.r) * (g.t1 - g.t0);
    let i = 0;
    while (i + 1 < pts.length && pts[i + 1].ts <= t) i++;
    setHover(i);
  };

  const shown = hover !== null && pts ? pts[hover] : pts?.[pts.length - 1];
  const first = pts?.[0];
  const moved = shown && first ? shown.p - first.p : 0;

  return (
    <figure>
      <div>
        <p className={`num text-3xl leading-none ${shown ? (shown.p >= 0.5 ? "text-back" : "text-fade") : "text-paper"}`}>
          {shown ? `${Math.round(shown.p * 100)}%` : odds !== null ? `${Math.round(odds * 100)}%` : " "}
        </p>
        <p className="num mt-2 text-xs text-paper-3">
          {!pts
            ? "Reading orders and trades from chain…"
            : hover !== null && shown
              ? `chance @${take.handle} is right · ${dayLabel(shown.ts)} ${clockTime(shown.ts)} ${zoneLabel()}`
              : pts.length < 2
                ? `chance @${take.handle} is right · no orders or trades yet`
                : `chance @${take.handle} is right · ${moved >= 0 ? "+" : ""}${Math.round(moved * 100)} points since the first order`}
        </p>
      </div>
      <div ref={boxRef} className="mt-4">
        {!g ? (
          <div className="flex h-[220px] w-full items-center justify-center bg-ink-2 text-xs text-paper-3" aria-busy={!pts}>
            {pts ? "The chart starts with the first pre-market order." : ""}
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            className="block touch-pan-y select-none"
            role="img"
            aria-label={`Chance @${take.handle} is right over time`}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {[0.25, 0.5, 0.75].map((p) => (
              <g key={p}>
                <line x1={PAD.l} x2={W - PAD.r} y1={g.y(p)} y2={g.y(p)} className="stroke-rule" strokeDasharray={p === 0.5 ? "4 4" : undefined} />
                <text x={W - PAD.r + 8} y={g.y(p) + 4} className="fill-paper-3 font-mono text-[10px]">
                  {p * 100}%
                </text>
              </g>
            ))}
            {take.commitEndTs > g.t0 && take.commitEndTs < g.t1 && (
              <>
                <line x1={g.x(take.commitEndTs)} x2={g.x(take.commitEndTs)} y1={PAD.t} y2={H - PAD.b} className="stroke-paper-3" strokeDasharray="2 3" />
                <text x={g.x(take.commitEndTs) + 4} y={PAD.t + 10} className="fill-paper-3 font-mono text-[10px] uppercase">
                  live
                </text>
              </>
            )}
            <defs>
              <linearGradient id={`chance-${take.id}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--color-back)" stopOpacity={0.2} />
                <stop offset="100%" stopColor="var(--color-back)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <path d={g.area} fill={`url(#chance-${take.id})`} />
            <path d={g.d} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-back" />
            {shown && (
              <circle cx={g.x(hover !== null ? shown.ts : g.t1)} cy={g.y(shown.p)} r={4} className="fill-back stroke-ink" strokeWidth={2} />
            )}
            <text x={PAD.l} y={H - 6} className="fill-paper-3 font-mono text-[10px]">
              {dayLabel(g.t0)} {clockTime(g.t0)}
            </text>
            <text x={W - PAD.r} y={H - 6} textAnchor="end" className="fill-paper-3 font-mono text-[10px]">
              {dayLabel(g.t1)} {clockTime(g.t1)} {zoneLabel()}
            </text>
          </svg>
        )}
      </div>
      <figcaption className="label mt-2">From pre-market orders, then each trade&apos;s price with the 2% fee taken out</figcaption>
    </figure>
  );
}

/** Both sides in every format, and what 10 mUSDC buys and pays. */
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
