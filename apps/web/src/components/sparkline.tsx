"use client";
import { formatPrice } from "@backtake/shared";
import { change, changeText, DAY, priceText, useCloses } from "@/lib/candles";
import type { Take } from "@/lib/takes";

const W = 112;
const H = 32;

/** Current price, 24h change and a 24h line for a feed row. Threshold dashed when it is in range. */
export function PriceSpark({ take }: { take: Take }) {
  const { closes } = useCloses(take.network, take.pool, DAY, undefined, 60_000);
  if (!closes || closes.length < 2) return <div className="h-8" aria-hidden />;

  const threshold = Number(formatPrice(take.threshold));
  const vals = closes.map((c) => c[1]);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || hi * 0.01;
  const t0 = closes[0][0];
  const t1 = closes[closes.length - 1][0];
  const x = (t: number) => ((t - t0) / (t1 - t0)) * (W - 4) + 2;
  const y = (v: number) => 2 + (1 - (v - lo) / span) * (H - 4);
  const path = closes.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const last = closes[closes.length - 1];
  const up = change(closes) >= 0;

  return (
    <div className="num flex items-center justify-between gap-4 text-xs">
      <div className="min-w-0 truncate">
        <span className="text-paper">{take.asset} {priceText(last[1])}</span>{" "}
        <span className={up ? "text-up" : "text-down"}>{changeText(change(closes))}</span> <span className="text-paper-3">24h</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden className="shrink-0">
        {threshold >= lo && threshold <= hi && (
          <line x1={0} x2={W} y1={y(threshold)} y2={y(threshold)} className="stroke-paper-3" strokeDasharray="2 3" />
        )}
        <path d={path} fill="none" strokeWidth={1.5} strokeLinejoin="round" className={up ? "stroke-up" : "stroke-down"} />
        <circle cx={x(last[0])} cy={y(last[1])} r={2} className={up ? "fill-up" : "fill-down"} />
      </svg>
    </div>
  );
}
