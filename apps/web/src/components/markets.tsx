"use client";
import { useState } from "react";
import { useTakes } from "@/lib/use-takes";
import type { Take } from "@/lib/takes";
import { useBookmarks } from "@/lib/prefs";
import { useModeration } from "@/lib/use-moderation";
import { MarketCard } from "./market-card";
import { OddsFormatPicker } from "./prefs-ui";

const FILTERS: { key: string; label: string; phases: Take["phase"][] | null }[] = [
  { key: "all", label: "All", phases: null },
  { key: "open", label: "Pre-market", phases: ["challenge", "launching"] },
  { key: "live", label: "Live", phases: ["live", "observing", "resolving"] },
  { key: "settled", label: "Resolved", phases: ["resolved", "refunded", "void", "cancelled"] },
  { key: "watch", label: "Watchlist", phases: null },
];

// Open and live markets first, soonest clock first; settled last, newest first.
const rank = (t: Take) => (["challenge", "launching", "live", "observing", "resolving"].includes(t.phase) ? 0 : 1);

export function Markets({ limit, filterable = true }: { limit?: number; filterable?: boolean }) {
  const { takes, error } = useTakes();
  const { ids: saved } = useBookmarks();
  const { hidden } = useModeration();
  const [filter, setFilter] = useState("all");
  const f = FILTERS.find((x) => x.key === filter)!;
  // Hidden markets stay reachable by link and in your watchlist, but leave the listings.
  const matches = (x: (typeof FILTERS)[number], t: Take) =>
    x.key === "watch" ? saved.has(t.id) : !hidden.some((h) => h.takeId === t.id) && (!x.phases || x.phases.includes(t.phase));

  if (error && !takes) return <p className="num py-10 text-sm text-fade">Could not reach devnet: {error}</p>;

  const rows = (takes ?? [])
    .filter((t) => matches(f, t))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.deadlineTs - b.deadlineTs : b.createdAt - a.createdAt))
    .slice(0, limit);

  return (
    <div>
      {filterable && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="tablist">
            {FILTERS.map((x) => (
              <button
                key={x.key}
                role="tab"
                aria-selected={filter === x.key}
                onClick={() => setFilter(x.key)}
                className={`rounded-full border px-3 py-1.5 text-xs ${
                  filter === x.key ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"
                }`}
              >
                {x.key === "watch" && "★ "}
                {x.label} <span className="num opacity-60">{takes ? (takes ?? []).filter((t) => matches(x, t)).length : ""}</span>
              </button>
            ))}
          </div>
          <OddsFormatPicker />
        </div>
      )}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {!takes
          ? [0, 1, 2, 3, 4, 5].slice(0, limit ?? 6).map((i) => <div key={i} className="card h-[300px] animate-pulse" aria-busy />)
          : rows.map((t) => <MarketCard key={t.id} take={t} takes={takes ?? undefined} />)}
      </div>
      {takes && rows.length === 0 && (
        <p className="py-10 text-sm text-paper-2">
          {f.key === "watch" ? "No saved markets yet. Tap the star on a market to keep it here." : "Nothing here right now."}
        </p>
      )}
    </div>
  );
}
