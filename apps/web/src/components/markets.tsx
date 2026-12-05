"use client";
import { useState } from "react";
import Link from "next/link";
import { KIND_LABEL, type MarketKind } from "@backtake/shared";
import { useTakes } from "@/lib/use-takes";
import type { Take } from "@/lib/takes";
import { useBookmarks } from "@/lib/prefs";
import { useModeration } from "@/lib/use-moderation";
import { musdc } from "@/lib/format";
import { canonicalToken, COIN_COLOR, KIND_COLOR } from "@/lib/palette";
import { nextClock } from "./phase";
import { MarketCard } from "./market-card";
import { OddsFormatPicker } from "./prefs-ui";
import { AssetBadge } from "./asset-badge";
import { MajorsStrip } from "./majors-strip";

const OPEN: Take["phase"][] = ["challenge", "launching", "live", "observing", "resolving"];

const FILTERS: { key: string; label: string; phases: Take["phase"][] | null; dot?: string; hint?: string }[] = [
  { key: "all", label: "All", phases: null },
  { key: "open", label: "Open", phases: OPEN, hint: "taking orders, trading or waiting on the result" },
  { key: "pre", label: "Pre-market", phases: ["challenge", "launching"], dot: "bg-gold" },
  { key: "live", label: "Live", phases: ["live"], dot: "bg-back" },
  { key: "closed", label: "Closed", phases: ["observing", "resolving", "refunded", "void", "cancelled"], dot: "bg-sky", hint: "trading over: waiting on the result, refunded, voided or cancelled" },
  { key: "settled", label: "Resolved", phases: ["resolved"], dot: "bg-paper-3" },
  { key: "watch", label: "★ Watchlist", phases: null },
];

const volume = (t: Take) => t.backTotal + t.fadeTotal;

const SORTS: { key: string; label: string; hint: string }[] = [
  { key: "featured", label: "Featured", hint: "picked by Vouchbook first, then open markets by nearest clock" },
  { key: "trending", label: "Trending", hint: "most money per hour since the market was listed" },
  { key: "volume", label: "Volume", hint: "most money in, all time" },
  { key: "newest", label: "Newest", hint: "most recently listed" },
  { key: "ending", label: "Ending soon", hint: "open markets whose next clock runs out first" },
];

/** Types in the order the create form offers them; "below" folds into "above". */
const KINDS: MarketKind[] = ["above", "range", "hit-high", "hit-low", "outperform", "fear-greed"];
const kindKey = (k: MarketKind): MarketKind => (k === "below" ? "above" : k);
const kindLabel = (k: MarketKind) => (k === "above" ? "Above / below" : KIND_LABEL[k]);

/** The tokens a market is about: one, both sides of a race, or the index for Fear & Greed. */
const tokensOf = (t: Take): string[] =>
  t.kind === "outperform" ? t.asset.split(/\s+vs\s+/i).map(canonicalToken) : t.kind === "fear-greed" ? ["Fear & Greed"] : [canonicalToken(t.asset)];

const MAJORS = ["BTC", "ETH", "SOL", "Fear & Greed"];

export function Markets({ limit, filterable = true }: { limit?: number; filterable?: boolean }) {
  const { takes, error } = useTakes();
  const { ids: saved } = useBookmarks();
  const { hidden, featured } = useModeration();
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("featured");
  const [token, setToken] = useState<string | null>(null);
  const [kind, setKind] = useState<MarketKind | null>(null);

  if (error && !takes) return <p className="num py-10 text-sm text-fade">Could not reach devnet: {error}</p>;

  const isHidden = (t: Take) => hidden.some((h) => h.takeId === t.id);
  // Hidden markets stay reachable by link and in your watchlist, but leave the listings.
  const inStatus = (x: (typeof FILTERS)[number], t: Take) => (x.key === "watch" ? saved.has(t.id) : !isHidden(t) && (!x.phases || x.phases.includes(t.phase)));
  const inToken = (t: Take) => !token || tokensOf(t).includes(token);
  const inKind = (t: Take) => !kind || kindKey(t.kind) === kind;
  const f = FILTERS.find((x) => x.key === filter)!;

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
    .filter((t) => (filterable ? inStatus(f, t) && inToken(t) && inKind(t) : !isHidden(t)))
    .sort(by[filterable ? sort : "featured"])
    .slice(0, limit);

  const grid = (
    <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 ${filterable ? "mt-4" : "mt-6"}`}>
      {!takes
        ? [0, 1, 2, 3, 4, 5].slice(0, limit ?? 6).map((i) => <div key={i} className="card h-[300px] animate-pulse" aria-busy />)
        : rows.map((t) => <MarketCard key={t.id} take={t} takes={takes ?? undefined} featured={featured.includes(t.id)} />)}
    </div>
  );
  if (!filterable) return grid;

  // Each control's counts respect the other active filters, so a number is what you get on click.
  const listed = all.filter((t) => !isHidden(t));
  const tokenCounts = new Map<string, number>();
  for (const t of listed.filter((t) => inStatus(f, t) && inKind(t))) for (const k of tokensOf(t)) tokenCounts.set(k, (tokenCounts.get(k) ?? 0) + 1);
  const others = [...tokenCounts].filter(([k]) => !MAJORS.includes(k)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const sample = (k: string) => listed.find((t) => t.kind !== "outperform" && tokensOf(t)[0] === k);
  const kindCount = (k: MarketKind) => listed.filter((t) => inStatus(f, t) && inToken(t) && kindKey(t.kind) === k).length;
  const active = [token, kind && kindLabel(kind), filter !== "all" && f.label].filter(Boolean) as string[];
  const clear = () => {
    setToken(null);
    setKind(null);
    setFilter("all");
  };

  const openCount = listed.filter((t) => OPEN.includes(t.phase)).length;
  const liveCount = listed.filter((t) => t.phase === "live").length;
  const totalVolume = listed.reduce((s, t) => s + volume(t), 0);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Markets</h1>
          <p className="mt-2 max-w-xl text-sm text-paper-2">
            Every market is a creator&apos;s call with a deadline. Back the creator if you think they&apos;re right, fade them if not.
            CoinGecko data resolves it.
          </p>
        </div>
        <div className="flex items-end gap-7">
          <dl className="num hidden gap-7 text-right sm:flex">
            <Stat k="open" v={takes ? String(openCount) : "…"} />
            <Stat k="live now" v={takes ? String(liveCount) : "…"} tone="text-back" />
            <Stat k="volume" v={takes ? musdc(totalVolume) : "…"} />
          </dl>
          <Link href="/create" className="rounded-[4px] bg-back px-4 py-2 text-sm font-semibold text-on-accent hover:bg-back/85">
            Create a market
          </Link>
        </div>
      </header>

      <section className="mt-8" aria-label="Major coins">
        <MajorsStrip counts={tokenCounts} selected={token} onSelect={setToken} />
      </section>

      <section className="mt-6 rounded-[8px] border border-rule bg-ink-2" aria-label="Filters">
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-rule px-2">
          <div className="-mb-px flex overflow-x-auto" role="tablist" aria-label="Status">
            {FILTERS.map((x) => {
              const n = takes ? all.filter((t) => inStatus(x, t) && inToken(t) && inKind(t)).length : null;
              return (
                <button
                  key={x.key}
                  role="tab"
                  title={x.hint}
                  aria-selected={filter === x.key}
                  onClick={() => setFilter(x.key)}
                  className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-sm ${
                    filter === x.key ? "border-paper text-paper" : "border-transparent text-paper-2 hover:text-paper"
                  }`}
                >
                  {x.dot && <span className={`size-1.5 rounded-full ${x.dot}`} />}
                  {x.label}
                  <span className="num text-xs text-paper-3">{n ?? ""}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-4 px-2 py-2">
            <label className="label flex items-center gap-2">
              <span>Sort</span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                title={SORTS.find((s) => s.key === sort)?.hint}
                className="rounded-[3px] border border-rule bg-ink px-2 py-1 text-xs normal-case tracking-normal text-paper outline-none focus:border-paper-3"
              >
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <OddsFormatPicker />
          </div>
        </div>

        <div className="grid gap-3 px-4 py-4">
          <Row label="Type">
            {KINDS.map((k) => {
              const n = kindCount(k);
              const on = kind === k;
              return (
                <button
                  key={k}
                  aria-pressed={on}
                  disabled={!n && !on}
                  onClick={() => setKind(on ? null : k)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs disabled:opacity-35 ${
                    on ? "text-paper" : "border-rule text-paper-2 hover:border-paper-3"
                  }`}
                  style={on ? { borderColor: KIND_COLOR[k], background: `${KIND_COLOR[k]}1f` } : undefined}
                >
                  <span className="size-1.5 rounded-full" style={{ background: KIND_COLOR[k] }} />
                  {kindLabel(k)}
                  <span className="num text-paper-3">{n}</span>
                </button>
              );
            })}
          </Row>
          {others.length > 0 && (
            <Row label="More tokens">
              {others.map(([k, n]) => {
                const on = token === k;
                const t = sample(k);
                return (
                  <button
                    key={k}
                    aria-pressed={on}
                    onClick={() => setToken(on ? null : k)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-xs ${
                      on ? "border-paper-2 bg-ink-3 text-paper" : "border-rule text-paper-2 hover:border-paper-3"
                    }`}
                  >
                    {t ? (
                      <span className="overflow-hidden rounded-full">
                        <AssetBadge take={t} size={20} />
                      </span>
                    ) : (
                      <span className="size-5" />
                    )}
                    <span className="num">{k}</span>
                    <span className="num text-paper-3">{n}</span>
                  </button>
                );
              })}
            </Row>
          )}
        </div>
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-paper-2">
        <span>
          <span className="num text-paper">{takes ? rows.length : "…"}</span> market{rows.length === 1 ? "" : "s"}
        </span>
        {active.map((a) => (
          <span key={a} className="rounded-[3px] border border-rule px-1.5 py-0.5 text-xs text-paper" style={COIN_COLOR[a] ? { borderColor: COIN_COLOR[a] } : undefined}>
            {a}
          </span>
        ))}
        {active.length > 0 && (
          <button onClick={clear} className="text-xs text-paper-3 underline underline-offset-2 hover:text-paper">
            clear filters
          </button>
        )}
        <span className="ml-auto hidden text-xs text-paper-3 md:inline">Sorted: {SORTS.find((s) => s.key === sort)?.hint}</span>
      </div>

      {grid}
      {takes && rows.length === 0 && (
        <div className="rounded-[8px] border border-dashed border-rule px-6 py-10 text-center">
          <p className="text-paper-2">
            {f.key === "watch" ? "No saved markets yet. Tap the star on a market to keep it here." : token ? `No ${token} markets match.` : "Nothing matches these filters."}
          </p>
          <p className="mt-3 flex justify-center gap-4 text-sm">
            {active.length > 0 && (
              <button onClick={clear} className="underline underline-offset-2">
                Clear filters
              </button>
            )}
            <Link href="/create" className="text-back underline underline-offset-2">
              Create a market{token && token !== "Fear & Greed" ? ` on ${token}` : ""}
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="label w-24 shrink-0 pt-1.5">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Stat({ k, v, tone = "text-paper" }: { k: string; v: string; tone?: string }) {
  return (
    <div>
      <dd className={`text-xl leading-none ${tone}`}>{v}</dd>
      <dt className="label mt-1.5">{k}</dt>
    </div>
  );
}
