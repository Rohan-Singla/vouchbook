"use client";
import type { ReactNode } from "react";
import { useModeration } from "@/lib/use-moderation";
import { useTakes } from "@/lib/use-takes";
import { MarketCard } from "./market-card";
import { AnimatedNumber } from "./motion";

const OPEN = ["challenge", "launching", "live", "observing"];

/** Headline numbers for the landing page, straight from chain. */
export function LandingStats() {
  const { takes } = useTakes();
  const settled = takes?.filter((t) => t.resolution) ?? [];
  const called = settled.filter((t) => t.resolution!.outcome === t.creatorSide).length;
  const whole = (n: number) => Math.round(n).toLocaleString("en-US");
  // Counts tick up from zero the first time the row is seen; the text ones stay plain.
  const stats: [string, ReactNode][] = [
    ["Markets", takes ? <AnimatedNumber value={takes.length} format={whole} /> : "…"],
    ["Open now", takes ? <AnimatedNumber value={takes.filter((t) => OPEN.includes(t.phase)).length} format={whole} /> : "…"],
    [
      "Volume",
      takes ? <AnimatedNumber value={takes.reduce((s, t) => s + t.backTotal + t.fadeTotal, 0)} format={(n) => `${whole(n)} mUSDC`} /> : "…",
    ],
    ["Creators right", takes ? (settled.length ? `${called} of ${settled.length}` : "none resolved yet") : "…"],
  ];
  return (
    <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-2 border-y border-rule py-3 text-sm">
      {stats.map(([k, v]) => (
        <div key={k} className="flex items-baseline gap-2">
          <dt className="order-2 text-paper-3">{k.toLowerCase()}</dt>
          <dd className="num order-1 text-paper">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The open market closing soonest, for the hero. */
/** The hero's example: the first market an admin featured, else the open market with the nearest deadline. Never a hidden one. */
export function FeaturedMarket() {
  const { takes } = useTakes();
  const { hidden, featured, ready } = useModeration();
  const shown = takes?.filter((x) => !hidden.some((h) => h.takeId === x.id)) ?? [];
  const pick = featured.map((id) => shown.find((x) => x.id === id)).find(Boolean);
  const t = pick ?? shown.filter((x) => x.phase === "challenge" || x.phase === "live").sort((a, b) => a.deadlineTs - b.deadlineTs)[0];
  if (!takes || !ready) return <div className="card h-[320px] animate-pulse" aria-busy />;
  return t ? <MarketCard take={t} featured={!!pick} /> : null;
}
