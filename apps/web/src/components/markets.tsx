"use client";
import { useState } from "react";
import { useTakes } from "@/lib/use-takes";
import type { Take } from "@/lib/takes";
import { useBookmarks } from "@/lib/prefs";
import { useModeration } from "@/lib/use-moderation";
import { nextClock } from "./phase";
import { MarketCard } from "./market-card";
import { OddsFormatPicker } from "./prefs-ui";

const OPEN: Take["phase"][] = ["challenge", "launching", "live", "observing", "resolving"];

const FILTERS: { key: string; label: string; phases: Take["phase"][] | null; hint?: string }[] = [
  { key: "all", label: "All", phases: null },
  { key: "open", label: "Open", phases: OPEN, hint: "taking orders, trading or waiting on the result" },
  { key: "pre", label: "Pre-market", phases: ["challenge", "launching"] },
  { key: "live", label: "Live", phases: ["live"] },
  { key: "closed", label: "Closed", phases: ["observing", "resolving", "refunded", "void", "cancelled"], hint: "trading over: waiting on the result, refunded, voided or cancelled" },
  { key: "settled", label: "Resolved", phases: ["resolved"] },
  { key: "watch", label: "Watchlist", phases: null },
];

const volume = (t: Take) => t.backTotal + t.fadeTotal;

/** The tokens a market is about: one, both sides of a race, or the index for Fear & Greed. */
const tokensOf = (t: Take): string[] =>
  t.kind === "outperform" ? t.asset.split(/\s+vs\s+/i).map((s) => s.toUpperCase()) : t.kind === "fear-greed" ? ["Fear & Greed"] : [t.asset.toUpperCase()];

const SORTS: { key: string; label: string; hint: string }[] = [
  { key: "featured", label: "Featured", hint: "picked by Vouchbook first, then open markets by nearest clock" },
  { key: "trending", label: "Trending", hint: "most money per hour since the market was listed" },
  { key: "volume", label: "Volume", hint: "most money in, all time" },
  { key: "newest", label: "Newest", hint: "most recently listed" },
  { key: "ending", label: "Ending soon", hint: "open markets whose next clock runs out first" },
];

export function Markets({ limit, filterable = true }: { limit?: number; filterable?: boolean }) {
  const { takes, error } = useTakes();
  const { ids: saved } = useBookmarks();
  const { hidden, featured } = useModeration();
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("featured");
  const [token, setToken] = useState<string | null>(null);
  const f = FILTERS.find((x) => x.key === filter)!;
  // Hidden markets stay reachable by link and in your watchlist, but leave the listings.
  const matches = (x: (typeof FILTERS)[number], t: Take) =>
    x.key === "watch" ? saved.has(t.id) : !hidden.some((h) => h.takeId === t.id) && (!x.phases || x.phases.includes(t.phase));

  if (error && !takes) return <p className="num py-10 text-sm text-fade">Could not reach devnet: {error}</p>;

  const now = Math.floor(Date.now() / 1000);
  const open = (t: Take) => (OPEN.includes(t.phase) ? 0 : 1);
  const clock = (t: Take) => nextClock(t)?.ts ?? t.deadlineTs;
  const pinned = (t: Take) => {
    const i = featured.indexOf(t.id);
    return i === -1 ? Infinity : i;
  };
  const by: Record<string, (a: Take, b: Take) => number> = {
    featured: (a, b) => pinned(a) - pinned(b) || open(a) - open(b) || (open(a) === 0 ? clock(a) - clock(b) : b.createdAt - a.createdAt),
    trending: (a, b) => open(a) - open(b) || volume(b) / Math.max(1, (now - b.createdAt) / 3600) - volume(a) / Math.max(1, (now - a.createdAt) / 3600),
    volume: (a, b) => volume(b) - volume(a),
    newest: (a, b) => b.createdAt - a.createdAt,
    ending: (a, b) => open(a) - open(b) || clock(a) - clock(b),
  };

  const listed = (takes ?? []).filter((t) => !hidden.some((h) => h.takeId === t.id));
  // Tokens with the most markets first.
  const counts = new Map<string, number>();
  for (const t of listed) for (const k of tokensOf(t)) counts.set(k, (counts.get(k) ?? 0) + 1);
  const tokens = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const rows = (takes ?? [])
    .filter((t) => matches(f, t) && (!token || tokensOf(t).includes(token)))
    .sort(by[filterable ? sort : "featured"])
    .slice(0, limit);

  return (
    <div>
      {filterable && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="tablist">
            {FILTERS.map((x) => (
              <button
                key={x.key}
                role="tab"
                title={x.hint}
                aria-selected={filter === x.key}
                onClick={() => setFilter(x.key)}
                className={`rounded-full border px-3 py-1.5 text-xs ${
                  filter === x.key ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"
                }`}
              >
                {x.key === "watch" && "★ "}
                {x.label} <span className="num opacity-60">{takes ? takes.filter((t) => matches(x, t) && (!token || tokensOf(t).includes(token))).length : ""}</span>
              </button>
            ))}
          </div>
          {tokens.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="label mr-1">Token</span>
              {tokens.map(([k, n]) => (
                <button
                  key={k}
                  aria-pressed={token === k}
                  onClick={() => setToken(token === k ? null : k)}
                  className={`num rounded-[3px] border px-2 py-1 text-xs ${
                    token === k ? "border-paper-2 bg-ink-3 text-paper" : "border-rule text-paper-2 hover:border-paper-3"
                  }`}
                >
                  {k} <span className="opacity-60">{n}</span>
                </button>
              ))}
              {token && (
                <button onClick={() => setToken(null)} className="label ml-1 underline underline-offset-2 hover:text-paper-2">
                  clear
                </button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="label flex items-center gap-2">
              <span>Sort by</span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                title={SORTS.find((s) => s.key === sort)?.hint}
                className="num rounded-[3px] border border-rule bg-ink-2 px-2 py-1 text-xs normal-case tracking-normal text-paper outline-none focus:border-paper-3"
              >
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <span className="hidden normal-case tracking-normal text-paper-3 sm:inline">{SORTS.find((s) => s.key === sort)?.hint}</span>
            </label>
            <OddsFormatPicker />
          </div>
        </div>
      )}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {!takes
          ? [0, 1, 2, 3, 4, 5].slice(0, limit ?? 6).map((i) => <div key={i} className="card h-[300px] animate-pulse" aria-busy />)
          : rows.map((t) => <MarketCard key={t.id} take={t} takes={takes ?? undefined} featured={featured.includes(t.id)} />)}
      </div>
      {takes && rows.length === 0 && (
        <p className="py-10 text-sm text-paper-2">
          {f.key === "watch" ? "No saved markets yet. Tap the star on a market to keep it here." : "Nothing here right now."}
        </p>
      )}
    </div>
  );
}
