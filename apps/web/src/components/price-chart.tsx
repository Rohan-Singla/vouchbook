"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatPrice } from "@backtake/shared";
import { clockTime, dayLabel, zoneLabel } from "@/lib/format";
import { change, changeText, priceText, RANGES, useCloses, type Range } from "@/lib/candles";
import type { Take } from "@/lib/takes";
import { CgLink } from "./cg-credit";

const H = 240;
const PAD = { l: 4, r: 72, t: 14, b: 24 };

/** Time label sized to the range: clock time for intraday, date and hour beyond that. */
function tickLabel(ts: number, range: Range) {
  const hm = clockTime(ts);
  if (range.timeframe === "minute") return hm;
  const md = dayLabel(ts);
  return range.timeframe === "day" || range.label === "30D" ? md : `${md} ${hm}`;
}

/**
 * The take's pool price from CoinGecko, against the threshold. Range toggles, hover readout.
 * A settled take opens on the two hours around its deadline; the other ranges end now.
 */
export function PriceChart({ take }: { take: Take }) {
  const settled = take.resolution !== null;
  const ranges = useMemo(
    () => (settled ? [{ ...RANGES[0], label: "Deadline" }, ...RANGES.slice(1)] : RANGES),
    [settled],
  );
  const [range, setRange] = useState<Range>(ranges[0]);
  const atDeadline = settled && range === ranges[0];
  // Pinned to deadline + 60 so the window's last candle is in view; undefined means "now".
  const before = atDeadline ? take.deadlineTs + 60 : undefined;
  const { closes, error } = useCloses(take.network, take.pool, range, before, atDeadline ? undefined : 30_000);

  // Drawn at the container's real width so axis text stays legible on a phone.
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const threshold = Number(formatPrice(take.threshold));
  // A trade's stop, drawn as a second line.
  const stop = take.stop ? Number(formatPrice(take.stop)) : null;
  const g = useMemo(() => {
    if (!closes || closes.length < 2) return null;
    const t0 = closes[0][0];
    const t1 = closes[closes.length - 1][0];
    const vals = closes.map((c) => c[1]);
    // Keep the threshold in frame unless it is far away, so the line does not flatten.
    const lo0 = Math.min(...vals);
    const hi0 = Math.max(...vals);
    const near = threshold > lo0 - (hi0 - lo0) * 1.5 && threshold < hi0 + (hi0 - lo0) * 1.5;
    const stopNear = stop !== null && stop > lo0 - (hi0 - lo0) * 1.5 && stop < hi0 + (hi0 - lo0) * 1.5;
    const lo = Math.min(lo0, near ? threshold : lo0, stopNear ? stop! : lo0);
    const hi = Math.max(hi0, near ? threshold : hi0, stopNear ? stop! : hi0);
    const span = hi - lo || hi * 0.01;
    const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - (lo - span * 0.1)) / (span * 1.2)) * (H - PAD.t - PAD.b);
    const path = closes.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const area = `${path}L${x(t1).toFixed(1)},${H - PAD.b}L${x(t0).toFixed(1)},${H - PAD.b}Z`;
    return { x, y, path, area, t0, t1, near, stopNear, lo, hi };
  }, [closes, threshold, stop, W]);

  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const onMove = (e: React.PointerEvent) => {
    if (!g || !closes || !svgRef.current) return;
    const box = svgRef.current.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    const t = g.t0 + ((vx - PAD.l) / (W - PAD.l - PAD.r)) * (g.t1 - g.t0);
    // Closes are sorted, so a binary search finds the nearest one.
    let a = 0;
    let b = closes.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (closes[m][0] < t) a = m;
      else b = m;
    }
    setHover(Math.abs(closes[a][0] - t) <= Math.abs(closes[b][0] - t) ? a : b);
  };

  const last = closes && closes.length ? closes[closes.length - 1] : null;
  const shown = hover !== null && closes ? closes[hover] : last;
  const winStart = take.deadlineTs - take.windowSecs;
  // Conventional direction colours: green if the range closed up, red if down.
  const up = closes ? change(closes) >= 0 : true;
  const tone = up ? "up" : "down";

  return (
    <figure>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="num text-3xl leading-none text-paper">{shown ? priceText(shown[1]) : " "}</p>
          <p className="num mt-2 text-xs text-paper-3">
            {shown && closes ? (
              hover !== null ? (
                `${tickLabel(shown[0], range)} ${zoneLabel()}`
              ) : (
                <>
                  <span className={up ? "text-up" : "text-down"}>{changeText(change(closes))}</span> over {atDeadline ? "the 2h to the deadline" : range.label}
                  {" · "}
                  {stop !== null
                    ? `take profit ${priceText(threshold)} · stop ${priceText(stop)}`
                    : `${shown[1] > threshold ? "above" : "at or below"} the ${priceText(threshold)} line`}
                </>
              )
            ) : (
              "Loading CoinGecko candles…"
            )}
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Chart range">
          {ranges.map((r) => (
            <button
              key={r.label}
              onClick={() => {
                setRange(r);
                setHover(null);
              }}
              aria-pressed={r === range}
              className={`num rounded-[2px] px-2 py-1 text-[11px] uppercase tracking-wider ${
                r === range ? "bg-ink-3 text-paper" : "text-paper-3 hover:text-paper-2"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={boxRef} className="mt-4">
        {error ? (
          <p className="num flex h-[240px] items-center text-xs text-paper-3">Chart unavailable: {error}</p>
        ) : !g || !closes ? (
          <div className="h-[240px] w-full bg-ink-2" aria-busy />
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            className="block touch-pan-y select-none"
            role="img"
            aria-label={`${take.asset} price, ${range.label}, against the ${priceText(threshold)} threshold`}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {/* Recessive grid: top and bottom of the price range. */}
            {[g.lo, g.hi].map((v) => (
              <g key={v}>
                <line x1={PAD.l} x2={W - PAD.r} y1={g.y(v)} y2={g.y(v)} className="stroke-rule" strokeWidth={1} />
                {!(g.near && Math.abs(g.y(v) - g.y(threshold)) < 18) && !(g.stopNear && stop !== null && Math.abs(g.y(v) - g.y(stop)) < 18) && (
                  <text x={W - PAD.r + 8} y={g.y(v) + 4} className="fill-paper-3 font-mono text-[10px]">
                    {priceText(v)}
                  </text>
                )}
              </g>
            ))}

            {winStart < g.t1 && take.deadlineTs > g.t0 && (
              <rect
                x={g.x(Math.max(winStart, g.t0))}
                y={PAD.t}
                width={Math.max(g.x(Math.min(take.deadlineTs, g.t1)) - g.x(Math.max(winStart, g.t0)), 1)}
                height={H - PAD.t - PAD.b}
                className="fill-paper/[0.06]"
              />
            )}
            {take.deadlineTs >= g.t0 && take.deadlineTs <= g.t1 && (
              <>
                <line x1={g.x(take.deadlineTs)} x2={g.x(take.deadlineTs)} y1={PAD.t} y2={H - PAD.b} className="stroke-paper-3" strokeDasharray="2 3" />
                <text x={g.x(take.deadlineTs) - 4} y={PAD.t + 10} textAnchor="end" className="fill-paper-3 font-mono text-[10px] uppercase">
                  deadline
                </text>
              </>
            )}

            {g.near && (
              <>
                <line x1={PAD.l} x2={W - PAD.r} y1={g.y(threshold)} y2={g.y(threshold)} className="stroke-paper-2" strokeDasharray="4 4" />
                <text x={W - PAD.r + 8} y={g.y(threshold) + 4} className="fill-paper font-mono text-[11px]">
                  {stop !== null ? "TP " : ""}
                  {priceText(threshold)}
                </text>
              </>
            )}
            {g.stopNear && stop !== null && (
              <>
                <line x1={PAD.l} x2={W - PAD.r} y1={g.y(stop)} y2={g.y(stop)} className="stroke-fade" strokeDasharray="4 4" />
                <text x={W - PAD.r + 8} y={g.y(stop) + 4} className="fill-fade font-mono text-[11px]">
                  SL {priceText(stop)}
                </text>
              </>
            )}

            <defs>
              <linearGradient id={`area-${take.id}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={`var(--color-${tone})`} stopOpacity={0.22} />
                <stop offset="100%" stopColor={`var(--color-${tone})`} stopOpacity={0} />
              </linearGradient>
            </defs>
            <path d={g.area} fill={`url(#area-${take.id})`} />
            <path d={g.path} fill="none" strokeWidth={2} strokeLinejoin="round" className={up ? "stroke-up" : "stroke-down"} />

            {hover !== null ? (
              <>
                <line x1={g.x(closes[hover][0])} x2={g.x(closes[hover][0])} y1={PAD.t} y2={H - PAD.b} className="stroke-paper-3" />
                <circle cx={g.x(closes[hover][0])} cy={g.y(closes[hover][1])} r={4.5} className={`${up ? "fill-up" : "fill-down"} stroke-ink`} strokeWidth={2} />
              </>
            ) : (
              last && (
                <>
                  <circle cx={g.x(last[0])} cy={g.y(last[1])} r={7} className={up ? "fill-up/25" : "fill-down/25"} />
                  <circle cx={g.x(last[0])} cy={g.y(last[1])} r={3.5} className={up ? "fill-up" : "fill-down"} />
                </>
              )
            )}

            <text x={PAD.l} y={H - 6} className="fill-paper-3 font-mono text-[10px]">
              {tickLabel(g.t0, range)}
            </text>
            <text x={W - PAD.r} y={H - 6} textAnchor="end" className="fill-paper-3 font-mono text-[10px]">
              {tickLabel(g.t1, range)} {zoneLabel()}
            </text>
          </svg>
        )}
      </div>

      <figcaption className="label mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1">
        <span><CgLink /> on-chain candles · {range.timeframe === "minute" ? `${range.aggregate}-minute` : range.aggregate === 1 ? "hourly" : `${range.aggregate}-hour`} closes</span>
        <span>{stop !== null ? (g ? tradeCaption(g.near, g.stopNear) : "") : g?.near === false ? `price line ${priceText(threshold)} is off this scale` : "dashed: price line · shaded: resolution window"}</span>
      </figcaption>
    </figure>
  );
}

/** A trade chart's caption: which of its two levels are drawn. */
function tradeCaption(tpShown: boolean, stopShown: boolean) {
  const drawn = [tpShown && "take profit", stopShown && "stop"].filter(Boolean).join(" and ");
  const off = !tpShown || !stopShown ? `${drawn ? "; " : ""}${!tpShown && !stopShown ? "both levels are" : "the other level is"} off this scale` : "";
  return `${drawn ? `dashed: ${drawn}` : ""}${off} · shaded: after trading closes`;
}
