"use client";
import { useEffect, useMemo, useState } from "react";
import type { Take } from "@/lib/takes";
import { formatPrice, type Price } from "@backtake/shared";

const W = 640;
const H = 220;
const PAD = { l: 8, r: 64, t: 12, b: 22 };

const toNum = (p: Price) => Number(formatPrice(p));

/** 1-minute closes of the take's pool against its threshold. Window shaded; deadline marked. */
export function PriceChart({ take }: { take: Take }) {
  const [closes, setCloses] = useState<[number, number][] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const settled = take.resolution !== null;
  useEffect(() => {
    let stop = false;
    const load = async () => {
      const now = Math.floor(Date.now() / 1000);
      const before = Math.min(now, take.deadlineTs + 60);
      const qs = new URLSearchParams({ network: take.network, pool: take.pool, before: String(before), limit: "120" });
      try {
        const res = await fetch(`/api/candles?${qs}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? res.status);
        if (!stop) setCloses(body.closes);
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    };
    load();
    if (settled) return () => void (stop = true);
    const t = setInterval(load, 30_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [take.network, take.pool, take.deadlineTs, settled]);

  const threshold = toNum(take.threshold);
  const g = useMemo(() => {
    if (!closes || closes.length < 2) return null;
    const t0 = closes[0][0];
    const t1 = Math.max(closes[closes.length - 1][0], take.deadlineTs);
    const vals = closes.map((c) => c[1]).concat(threshold);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = hi - lo || hi * 0.01;
    const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - (lo - span * 0.15)) / (span * 1.3)) * (H - PAD.t - PAD.b);
    const path = closes.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const last = closes[closes.length - 1];
    return { x, y, path, last, t0, t1 };
  }, [closes, threshold, take.deadlineTs]);

  if (error) return <p className="num text-xs text-paper-3">Chart unavailable: {error}</p>;
  if (!g) return <div className="h-[220px] w-full bg-ink-2" aria-busy />;

  const above = g.last[1] > threshold;
  const winStart = take.deadlineTs - take.windowSecs;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${take.asset} price against the ${formatPrice(take.threshold)} threshold`}>
        {winStart < g.t1 && (
          <rect
            x={g.x(Math.max(winStart, g.t0))}
            y={PAD.t}
            width={Math.max(g.x(take.deadlineTs) - g.x(Math.max(winStart, g.t0)), 0)}
            height={H - PAD.t - PAD.b}
            className="fill-paper/[0.06]"
          />
        )}
        <line x1={PAD.l} x2={W - PAD.r} y1={g.y(threshold)} y2={g.y(threshold)} className="stroke-paper-3" strokeDasharray="3 4" />
        <text x={W - PAD.r + 6} y={g.y(threshold) + 4} className="fill-paper-2 font-mono text-[11px]">
          ${formatPrice(take.threshold)}
        </text>
        <line x1={g.x(take.deadlineTs)} x2={g.x(take.deadlineTs)} y1={PAD.t} y2={H - PAD.b} className="stroke-rule" />
        <path d={g.path} fill="none" strokeWidth={1.5} className={above ? "stroke-back" : "stroke-fade"} />
        <circle cx={g.x(g.last[0])} cy={g.y(g.last[1])} r={3} className={above ? "fill-back" : "fill-fade"} />
        <text x={W - PAD.r + 6} y={g.y(g.last[1]) + 4} className={`font-mono text-[11px] ${above ? "fill-back" : "fill-fade"}`}>
          {g.last[1].toPrecision(6)}
        </text>
        <text x={g.x(take.deadlineTs)} y={H - 6} textAnchor="end" className="fill-paper-3 font-mono text-[10px] uppercase">
          deadline
        </text>
      </svg>
      <figcaption className="label mt-2 flex justify-between">
        <span>1-minute closes · last 2h</span>
        <span>shaded: settlement window</span>
      </figcaption>
    </figure>
  );
}
