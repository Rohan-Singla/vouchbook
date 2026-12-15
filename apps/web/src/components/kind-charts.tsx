"use client";
import { useEffect, useState } from "react";
import { formatPrice, relativePair, relativeSymbols } from "@backtake/shared";
import type { Take } from "@/lib/takes";
import { CgLink } from "./cg-credit";

/** The last 30 days of CoinGecko's Fear and Greed index against the market's level. */
export function FearGreedChart({ take }: { take: Take }) {
  const [pts, setPts] = useState<[number, number, string][] | null>(null);
  useEffect(() => {
    fetch("/api/fng")
      .then((r) => (r.ok ? r.json() : { points: [] }))
      .then((b) => setPts(b.points))
      .catch(() => setPts([]));
  }, []);
  const level = Number(formatPrice(take.threshold));
  if (!pts) return <div className="h-[220px] bg-ink-2" aria-busy />;
  if (!pts.length) return <p className="text-sm text-paper-3">The index is unavailable right now.</p>;
  const last = pts[pts.length - 1];
  const W = 640;
  const H = 200;
  const x = (i: number) => 8 + (i / Math.max(1, pts.length - 1)) * (W - 52);
  const y = (v: number) => 10 + (1 - v / 100) * (H - 30);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  return (
    <figure>
      <p className={`num text-3xl leading-none ${last[1] > level ? "text-back" : "text-fade"}`}>{last[1]}</p>
      <p className="num mt-2 text-xs text-paper-3">
        latest daily value ({last[2].replace(/_/g, " ")}) · the market asks for above {level}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 block w-full" role="img" aria-label="Fear and Greed index, last 30 days">
        {[25, 50, 75].map((v) => (
          <g key={v}>
            <line x1={8} x2={W - 44} y1={y(v)} y2={y(v)} className="stroke-rule" />
            <text x={W - 38} y={y(v) + 4} className="fill-paper-3 font-mono text-[10px]">{v}</text>
          </g>
        ))}
        <line x1={8} x2={W - 44} y1={y(level)} y2={y(level)} className="stroke-paper-2" strokeDasharray="4 4" />
        <path d={d} fill="none" strokeWidth={2} className="stroke-sky" />
        <circle cx={x(pts.length - 1)} cy={y(last[1])} r={4} className="fill-sky" />
      </svg>
      <figcaption className="label mt-2"><CgLink /> Fear & Greed index · daily · dashed: the market&apos;s level</figcaption>
    </figure>
  );
}

/** How far each coin has moved since the pre-market ended (or since now, before that). */
export function RelativePanel({ take }: { take: Take }) {
  const { a, b } = relativePair(take.pool);
  const sym = relativeSymbols(take.asset);
  const [coins, setCoins] = useState<{ id: string; changePct: number | null }[] | null>(null);
  useEffect(() => {
    fetch(`/api/relative?ids=${a},${b}&from=${take.commitEndTs}&to=${take.deadlineTs}`)
      .then((r) => (r.ok ? r.json() : { coins: [] }))
      .then((x) => setCoins(x.coins))
      .catch(() => setCoins([]));
  }, [a, b, take.commitEndTs]);
  const started = Date.now() / 1000 >= take.commitEndTs;
  if (!coins) return <div className="h-[160px] bg-ink-2" aria-busy />;
  const [ca, cb] = coins;
  const max = Math.max(1, ...coins.map((c) => Math.abs(c.changePct ?? 0)));
  const lead = ca?.changePct != null && cb?.changePct != null ? ca.changePct - cb.changePct : null;
  return (
    <figure>
      <p className={`num text-3xl leading-none ${lead === null ? "text-paper" : lead > 0 ? "text-back" : "text-fade"}`}>
        {lead === null ? "n/a" : `${lead >= 0 ? "+" : ""}${lead.toFixed(2)} pts`}
      </p>
      <p className="num mt-2 text-xs text-paper-3">
        {sym.a} vs {sym.b}, {started ? "since the pre-market ended" : "the race starts when the pre-market ends"}
      </p>
      <div className="mt-6 space-y-4">
        {[
          [sym.a, ca],
          [sym.b, cb],
        ].map(([label, c]) => {
          const v = (c as { changePct: number | null } | undefined)?.changePct ?? null;
          return (
            <div key={label as string}>
              <div className="num flex justify-between text-sm">
                <span>{label as string}</span>
                <span className={v === null ? "text-paper-3" : v >= 0 ? "text-up" : "text-down"}>{v === null ? "n/a" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`}</span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-ink-3">
                <div className={`h-2 rounded-full ${v !== null && v >= 0 ? "bg-up" : "bg-down"}`} style={{ width: `${v === null ? 0 : (Math.abs(v) / max) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <figcaption className="label mt-4"><CgLink /> aggregated USD prices</figcaption>
    </figure>
  );
}
