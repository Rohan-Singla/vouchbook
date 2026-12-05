"use client";
import { useTakes } from "@/lib/use-takes";
import { volumeOf } from "@/lib/takes";
import { MarketCard } from "./market-card";

const OPEN = ["challenge", "launching", "live", "observing"];

/** Headline numbers for the landing page, straight from chain. */
export function LandingStats() {
  const { takes } = useTakes();
  const settled = takes?.filter((t) => t.resolution) ?? [];
  const called = settled.filter((t) => t.resolution!.outcome === t.creatorSide).length;
  const stats: [string, string][] = [
    ["Markets", takes ? String(takes.length) : "…"],
    ["Open now", takes ? String(takes.filter((t) => OPEN.includes(t.phase)).length) : "…"],
    ["Volume", takes ? `${Math.round(takes.reduce((s, t) => s + volumeOf(t), 0)).toLocaleString("en-US")} mUSDC` : "…"],
    ["Creators right", takes ? (settled.length ? `${called} of ${settled.length}` : "none resolved yet") : "…"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule md:grid-cols-4">
      {stats.map(([k, v]) => (
        <div key={k} className="bg-ink-2 px-5 py-4">
          <dt className="label">{k}</dt>
          <dd className="num mt-1.5 text-xl text-paper">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The open market closing soonest, for the hero. */
export function FeaturedMarket() {
  const { takes } = useTakes();
  const t = takes?.filter((x) => x.phase === "challenge" || x.phase === "live").sort((a, b) => a.deadlineTs - b.deadlineTs)[0] ?? takes?.[0];
  if (!takes) return <div className="card h-[320px] animate-pulse" aria-busy />;
  return t ? <MarketCard take={t} /> : null;
}
