"use client";
import { useState } from "react";
import Link from "next/link";
import { type MarketKind } from "@backtake/shared";
import { useTakes } from "@/lib/use-takes";
import { isFast, type Take } from "@/lib/takes";
import { useBookmarks } from "@/lib/prefs";
import { useModeration } from "@/lib/use-moderation";
import { useMajors } from "@/lib/use-majors";
import { canonicalToken, MAJORS } from "@/lib/palette";
import { nextClock } from "./phase";
import { MarketCard } from "./market-card";
import { StaggerItem } from "./motion";
import { OddsFormatPicker } from "./prefs-ui";
import { AssetBadge } from "./asset-badge";
import { CoinPriceCard } from "./coin-price-card";

const OPEN: Take["phase"][] = ["challenge", "launching", "live", "observing", "resolving"];

const STATUS: { key: string; label: string; phases: Take["phase"][] | null; icon: keyof typeof ICONS; hint?: string }[] = [
  { key: "all", label: "All", phases: null, icon: "grid" },
  { key: "live", label: "Live", phases: ["live"], icon: "live" },
  { key: "pre", label: "Pre-market", phases: ["challenge", "launching"], icon: "clock" },
  { key: "fast", label: "Fast", phases: OPEN, icon: "bolt", hint: "open markets that resolve within a day of listing" },
  { key: "open", label: "Open", phases: OPEN, icon: "open", hint: "taking orders, trading or waiting on the result" },
  { key: "closed", label: "Closed", phases: ["observing", "resolving", "refunded", "void", "cancelled"], icon: "lock", hint: "trading over: waiting on the result, refunded, voided or cancelled" },
  { key: "settled", label: "Resolved", phases: ["resolved"], icon: "check" },
  { key: "watch", label: "Watchlist", phases: null, icon: "star" },
];

/** Market types as tabs. "below" folds into Above / Below. */
const TYPES: { key: MarketKind | null; label: string }[] = [
  { key: null, label: "All" },
  { key: "above", label: "Above / Below" },
  { key: "range", label: "Price Range" },
  { key: "hit-high", label: "Hit Price" },
  { key: "hit-low", label: "Drop To" },
  { key: "outperform", label: "Outperforms" },
  { key: "fear-greed", label: "Fear & Greed" },
  { key: "long", label: "Trades" },
];
const kindKey = (k: MarketKind): MarketKind => (k === "below" ? "above" : k === "short" ? "long" : k);

const SORTS: { key: string; label: string; hint: string }[] = [
  { key: "featured", label: "Featured", hint: "picked by Vouchbook first, then open markets by nearest clock" },
  { key: "newest", label: "Newest", hint: "most recently listed" },
  { key: "volume", label: "Volume", hint: "most money in, all time" },
  { key: "trending", label: "Trending", hint: "most money per hour since the market was listed" },
  { key: "ending", label: "Ending", hint: "open markets whose next clock runs out first" },
];

const volume = (t: Take) => t.backTotal + t.fadeTotal;

/** The tokens a market is about: one, both sides of a race, or the index for Fear & Greed. */
const tokensOf = (t: Take): string[] =>
  t.kind === "outperform" ? t.asset.split(/\s+vs\s+/i).map(canonicalToken) : t.kind === "fear-greed" ? ["FNG"] : [canonicalToken(t.asset)];

export function Markets({ limit, filterable = true }: { limit?: number; filterable?: boolean }) {
  const { takes, error } = useTakes();
  const { ids: saved } = useBookmarks();
  const { hidden, featured } = useModeration();
  const majors = useMajors();
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("featured");
  const [token, setToken] = useState<string | null>(null);
  const [kind, setKind] = useState<MarketKind | null>(null);
  const [q, setQ] = useState("");
  const [coinQ, setCoinQ] = useState("");

  if (error && !takes) return <p className="num py-10 text-sm text-fade">Could not reach devnet: {error}</p>;

  const isHidden = (t: Take) => hidden.some((h) => h.takeId === t.id);
  // Hidden markets stay reachable by link and in your watchlist, but leave the listings.
  const inStatus = (x: (typeof STATUS)[number], t: Take) =>
    x.key === "watch" ? saved.has(t.id) : !isHidden(t) && (!x.phases || x.phases.includes(t.phase)) && (x.key !== "fast" || isFast(t));
  const inToken = (t: Take) => !token || tokensOf(t).includes(token);
  const inKind = (t: Take) => !kind || kindKey(t.kind) === kind;
  const needle = q.trim().toLowerCase();
  const inSearch = (t: Take) => !needle || `${t.asset} ${t.handle} ${t.quote}`.toLowerCase().includes(needle);
  const s = STATUS.find((x) => x.key === status)!;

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

  const all = takes ?? [];
  const rows = all
    .filter((t) => (filterable ? inStatus(s, t) && inToken(t) && inKind(t) && inSearch(t) : !isHidden(t)))
    .sort(by[filterable ? sort : "featured"])
    .slice(0, limit);

  if (!filterable) {
    return (
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {!takes
          ? [0, 1, 2].slice(0, limit ?? 3).map((i) => <div key={i} className="h-[210px] animate-pulse rounded-[12px] bg-ink-2" aria-busy />)
          : rows.map((t, i) => (
              <StaggerItem key={t.id} index={i} className="flex">
                <MarketCard take={t} featured={featured.includes(t.id)} />
              </StaggerItem>
            ))}
      </div>
    );
  }

  // Each list counts what you would see on click, given the other filters.
  const listed = all.filter((t) => !isHidden(t));
  const statusCount = (x: (typeof STATUS)[number]) => all.filter((t) => inStatus(x, t) && inToken(t) && inKind(t)).length;
  const tokenCounts = new Map<string, number>();
  for (const t of listed.filter((t) => inStatus(s, t) && inKind(t))) for (const k of tokensOf(t)) tokenCounts.set(k, (tokenCounts.get(k) ?? 0) + 1);
  const majorSyms: string[] = MAJORS.map((m) => m.sym);
  const others = [...tokenCounts].filter(([k]) => !majorSyms.includes(k) && k !== "FNG").sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const cq = coinQ.trim().toLowerCase();
  const coinMatch = (...names: string[]) => !cq || names.some((n) => n.toLowerCase().includes(cq));
  const sample = (k: string) => listed.find((t) => t.kind !== "outperform" && tokensOf(t)[0] === k);

  // A major coin's live price leads the grid: Bitcoin by default, or the coin you picked.
  const pinnedCoin = majors?.find((m) => m.symbol === (token && majorSyms.includes(token) ? token : !token && !kind && status === "all" && !needle ? "BTC" : ""));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
        <nav aria-label="Status" className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:mx-0 lg:flex-col lg:overflow-visible">
          {STATUS.map((x) => (
            <SideItem key={x.key} on={status === x.key} onClick={() => setStatus(x.key)} title={x.hint} count={takes ? statusCount(x) : null}>
              <Icon name={x.icon} />
              {x.label}
            </SideItem>
          ))}
        </nav>
        <p className="label mt-6 hidden border-t border-rule pt-5 lg:block">Coins</p>
        <label className="mt-2 flex items-center gap-2 rounded-[8px] border border-rule px-3 py-1.5 focus-within:border-paper-3">
          <Icon name="search" />
          <input
            value={coinQ}
            onChange={(e) => setCoinQ(e.target.value)}
            placeholder="Search coins"
            aria-label="Search coins"
            className="w-full bg-transparent text-sm outline-none placeholder:text-paper-3"
          />
        </label>
        <nav aria-label="Coins" className="-mx-1 mt-2 flex gap-1 overflow-x-auto pb-1 lg:mx-0 lg:flex-col lg:overflow-visible">
          {MAJORS.filter((m) => coinMatch(m.name, m.sym)).map((m) => {
            const img = majors?.find((x) => x.symbol === m.sym)?.image;
            return (
              <SideItem key={m.sym} on={token === m.sym} onClick={() => setToken(token === m.sym ? null : m.sym)} count={tokenCounts.get(m.sym) ?? 0}>
                {img ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={img} alt="" width={18} height={18} className="rounded-full" />
                ) : (
                  <span className="size-[18px] rounded-full bg-ink-3" />
                )}
                {m.name}
              </SideItem>
            );
          })}
          {others.filter(([k]) => coinMatch(k)).map(([k, n]) => {
            const t = sample(k);
            return (
              <SideItem key={k} on={token === k} onClick={() => setToken(token === k ? null : k)} count={n}>
                {t ? (
                  <span className="overflow-hidden rounded-full">
                    <AssetBadge take={t} size={18} />
                  </span>
                ) : (
                  <span className="size-[18px] rounded-full bg-ink-3" />
                )}
                {k}
              </SideItem>
            );
          })}
          {coinMatch("Fear & Greed", "fng", "sentiment") && (
          <SideItem on={token === "FNG"} onClick={() => setToken(token === "FNG" ? null : "FNG")} count={tokenCounts.get("FNG") ?? 0}>
            <Icon name="gauge" />
            Fear &amp; Greed
          </SideItem>
          )}
          {cq && !MAJORS.some((m) => coinMatch(m.name, m.sym)) && !others.some(([k]) => coinMatch(k)) && !coinMatch("Fear & Greed", "fng") && (
            <p className="px-3 py-2 text-sm text-paper-3">
              No markets on that coin yet.{" "}
              <Link href="/create" className="underline underline-offset-2">
                Create one
              </Link>
            </p>
          )}
        </nav>
        <div className="mt-6 hidden border-t border-rule pt-5 lg:block">
          <OddsFormatPicker stacked />
        </div>
      </aside>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-4">
            <h1 className="shrink-0 text-2xl font-semibold tracking-tight">Markets</h1>
            <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Market type">
              {TYPES.map((t) => (
                <button
                  key={t.label}
                  role="tab"
                  aria-selected={kind === t.key}
                  onClick={() => setKind(t.key)}
                  className={`shrink-0 rounded-[8px] px-3 py-1.5 text-sm ${kind === t.key ? "bg-ink-3 text-paper" : "text-paper-2 hover:text-paper"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <Link href="/create" className="shrink-0 rounded-[8px] border border-rule px-3 py-1.5 text-sm text-paper hover:border-paper-3">
            + Create market
          </Link>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-full border border-rule px-4 py-2 focus-within:border-paper-3">
            <Icon name="search" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search markets, coins or creators"
              className="w-full bg-transparent text-sm outline-none placeholder:text-paper-3"
            />
          </label>
          {SORTS.map((x) => (
            <button
              key={x.key}
              title={x.hint}
              aria-pressed={sort === x.key}
              onClick={() => setSort(x.key)}
              className={`rounded-full border px-3.5 py-2 text-sm ${sort === x.key ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:text-paper"}`}
            >
              {x.label}
            </button>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {pinnedCoin && <CoinPriceCard coin={pinnedCoin} />}
          {!takes
            ? [0, 1, 2, 3, 4].map((i) => <div key={i} className="h-[210px] animate-pulse rounded-[12px] bg-ink-2" aria-busy />)
            : rows.map((t, i) => (
                <StaggerItem key={t.id} index={i} className="flex">
                  <MarketCard take={t} featured={featured.includes(t.id)} />
                </StaggerItem>
              ))}
        </div>
        {takes && rows.length === 0 && (
          <div className="mt-4 rounded-[12px] border border-dashed border-rule px-6 py-10 text-center">
            <p className="text-paper-2">
              {status === "watch" ? "No saved markets yet. Tap the bookmark on a market to keep it here." : token ? `No ${token === "FNG" ? "Fear & Greed" : token} markets here yet.` : "Nothing matches these filters."}
            </p>
            <Link href="/create" className="mt-3 inline-block text-sm text-paper underline underline-offset-2">
              Create one
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

function SideItem({ on, onClick, count, title, children }: { on: boolean; onClick: () => void; count: number | null; title?: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={`flex shrink-0 items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm lg:w-full ${on ? "bg-ink-3 text-paper" : "text-paper-2 hover:bg-ink-2 hover:text-paper"}`}
    >
      {children}
      <span className="num ml-auto pl-2 text-xs text-paper-3">{count ?? ""}</span>
    </button>
  );
}

const ICONS = {
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  live: "M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2",
  bolt: "M13 3L5 14h6l-1 7l8-11h-6z",
  open: "M4 18l5-6 4 3 7-9",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  check: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8 12l3 3 5-6",
  star: "M12 4l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z",
  gauge: "M4 16a8 8 0 0 1 16 0M12 16l4-5",
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4",
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}
