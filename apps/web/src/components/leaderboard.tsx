"use client";
import { Info } from "@/components/info";
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { signed } from "@/lib/format";
import { useTraderNames } from "@/lib/trader-names";
import { TraderLabel, TraderLink } from "./trader-label";
import { useLeaderboard, type CreatorScore, type TraderScore } from "@/lib/leaderboard";
import { useWallet } from "@/lib/wallet";

type CreatorSort = "called" | "hitRate" | "volume" | "backers" | "faders" | "calls" | "recent";
type TraderSort = "pnl" | "markets" | "won" | "spent";

const CREATOR_SORTS: { key: CreatorSort; label: string; hint: string }[] = [
  { key: "called", label: "Most called", hint: "Calls that came true, then hit rate" },
  { key: "hitRate", label: "Hit rate", hint: "Share of resolved calls that came true" },
  { key: "volume", label: "Volume", hint: "mUSDC traded on their calls" },
  { key: "backers", label: "Best to back", hint: "What their backers won, net" },
  { key: "faders", label: "Best to fade", hint: "What their faders won, net" },
  { key: "calls", label: "Most calls", hint: "Markets listed on their calls" },
  { key: "recent", label: "Recent", hint: "Newest call first" },
];
const TRADER_SORTS: { key: TraderSort; label: string; hint: string }[] = [
  { key: "pnl", label: "P&L", hint: "Profit or loss on finished markets" },
  { key: "won", label: "Most wins", hint: "Markets where they came out ahead" },
  { key: "markets", label: "Most markets", hint: "Finished markets traded" },
  { key: "spent", label: "Paid in", hint: "mUSDC put into finished markets" },
];

/** Minimum resolved calls (creators) or finished markets (traders), so one lucky call does not top the table. */
const MINIMUMS = [0, 3, 5] as const;
/** How recently a creator's last call was listed. */
const WINDOWS = [
  { key: "all", label: "All time", secs: Infinity },
  { key: "30d", label: "30 days", secs: 30 * 86400 },
  { key: "7d", label: "7 days", secs: 7 * 86400 },
] as const;

const creatorOrder: Record<CreatorSort, (a: CreatorScore, b: CreatorScore) => number> = {
  called: (a, b) => b.called - a.called || (b.hitRate ?? -1) - (a.hitRate ?? -1) || b.volume - a.volume,
  // Ties broken by sample size: 3 of 3 ranks above 1 of 1.
  hitRate: (a, b) => (b.hitRate ?? -1) - (a.hitRate ?? -1) || b.settled - a.settled,
  volume: (a, b) => b.volume - a.volume,
  backers: (a, b) => b.backers.net - a.backers.net,
  faders: (a, b) => b.faders.net - a.faders.net,
  calls: (a, b) => b.calls - a.calls || b.called - a.called,
  recent: (a, b) => b.lastCallAt - a.lastCallAt,
};
const traderOrder: Record<TraderSort, (a: TraderScore, b: TraderScore) => number> = {
  pnl: (a, b) => b.pnl - a.pnl,
  won: (a, b) => b.won - a.won || b.pnl - a.pnl,
  markets: (a, b) => b.markets - a.markets || b.pnl - a.pnl,
  spent: (a, b) => b.spent - a.spent,
};

export function Leaderboard() {
  const { publicKey } = useWallet();
  const [tab, setTab] = useState<"creators" | "traders">("creators");
  const { data, error } = useLeaderboard();
  const me = publicKey?.toBase58();
  const names = useTraderNames();

  const [q, setQ] = useState("");
  const [creatorSort, setCreatorSort] = useState<CreatorSort>("called");
  const [traderSort, setTraderSort] = useState<TraderSort>("pnl");
  const [minimum, setMinimum] = useState<(typeof MINIMUMS)[number]>(0);
  const [window, setWindow] = useState<(typeof WINDOWS)[number]["key"]>("all");
  const [openOnly, setOpenOnly] = useState(false);
  const [profitOnly, setProfitOnly] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);

  const creators = useMemo(() => {
    if (!data) return null;
    const needle = q.trim().replace(/^@/, "").toLowerCase();
    const since = Date.now() / 1000 - WINDOWS.find((w) => w.key === window)!.secs;
    return data.creators
      .filter((c) => !needle || c.handle.toLowerCase().includes(needle))
      .filter((c) => c.settled >= minimum)
      .filter((c) => c.lastCallAt >= since)
      .filter((c) => !openOnly || c.open > 0)
      .sort(creatorOrder[creatorSort]);
  }, [data, q, minimum, window, openOnly, creatorSort]);

  const traders = useMemo(() => {
    if (!data) return null;
    const needle = q.trim().toLowerCase();
    return data.traders
      .filter((r) => !needle || r.wallet.toLowerCase().includes(needle) || !!names[r.wallet]?.handle.toLowerCase().includes(needle.replace(/^@/, "")))
      .filter((r) => r.markets >= minimum)
      .filter((r) => !profitOnly || r.pnl > 0)
      .filter((r) => !(mineOnly && me) || r.wallet === me)
      .sort(traderOrder[traderSort]);
  }, [data, q, minimum, profitOnly, mineOnly, me, traderSort, names]);

  const filtered =
    q.trim() !== "" || minimum > 0 || (tab === "creators" ? window !== "all" || openOnly : profitOnly || (mineOnly && !!me));
  const reset = () => {
    setQ("");
    setMinimum(0);
    setWindow("all");
    setOpenOnly(false);
    setProfitOnly(false);
    setMineOnly(false);
  };

  const net = (n: number, spent: number) =>
    spent > 0 ? <span className={n >= 0 ? "text-up" : "text-down"}>{signed(n)}</span> : <span className="text-paper-3">n/a</span>;

  return (
    <div>
      <div className="flex gap-2">
        {(["creators", "traders"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full border px-3 py-1.5 text-xs ${tab === t ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`}
          >
            {t === "creators" ? "Creators" : "Traders"}
          </button>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-full border border-rule px-4 py-2 focus-within:border-paper-3">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-paper-3" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tab === "creators" ? "Search creators" : "Search a handle or wallet"}
            aria-label={tab === "creators" ? "Search creators" : "Search wallets"}
            className="w-full bg-transparent text-sm outline-none placeholder:text-paper-3"
          />
        </label>
        {(tab === "creators" ? CREATOR_SORTS : TRADER_SORTS).map((s) => {
          const on = tab === "creators" ? creatorSort === s.key : traderSort === s.key;
          return (
            <button
              key={s.key}
              title={s.hint}
              aria-pressed={on}
              onClick={() => (tab === "creators" ? setCreatorSort(s.key as CreatorSort) : setTraderSort(s.key as TraderSort))}
              className={`rounded-full border px-3.5 py-2 text-sm ${on ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:text-paper"}`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <Segment
          label={tab === "creators" ? "Resolved calls" : "Finished markets"}
          options={MINIMUMS.map((m) => ({ key: m, label: m === 0 ? "Any" : `${m}+` }))}
          value={minimum}
          onChange={setMinimum}
        />
        {tab === "creators" ? (
          <>
            <Segment label="Last call" options={WINDOWS.map((w) => ({ key: w.key, label: w.label }))} value={window} onChange={setWindow} />
            <Toggle on={openOnly} onChange={setOpenOnly}>
              Has open markets
            </Toggle>
          </>
        ) : (
          <>
            <Toggle on={profitOnly} onChange={setProfitOnly}>
              In profit
            </Toggle>
            {me && (
              <Toggle on={mineOnly} onChange={setMineOnly}>
                Only me
              </Toggle>
            )}
          </>
        )}
        {filtered && (
          <button onClick={reset} className="text-paper-3 underline underline-offset-2 hover:text-paper">
            Clear filters
          </button>
        )}
      </div>

      {tab === "creators" ? (
        <Table
          head={["#", "Creator", "Called", "Hit rate", "Backers won", "Faders won", "Calls", "Volume"]}
          tips={{
            2: "Finished calls that came true.",
            3: "Calls that came true, out of the calls that have finished.",
            4: "What everyone who sided with the creator got back minus what they paid, on finished markets.",
            5: "The same for everyone who bet against the creator.",
          }}
          sortable={{ 2: "called", 3: "hitRate", 4: "backers", 5: "faders", 6: "calls", 7: "volume" }}
          active={creatorSort}
          onSort={(k) => setCreatorSort(k as CreatorSort)}
          rows={
            creators?.map((c, i) => [
              <span key="i" className="text-paper-3">{i + 1}</span>,
              <Link key="h" href={`/creator/${c.handle}`} className="text-paper hover:underline">
                @{c.handle}
                {c.open > 0 && <span className="label ml-2 text-back">{c.open} open</span>}
              </Link>,
              <span key="c">
                <span className="text-back">{c.called}</span>
                <span className="text-paper-3"> / {c.settled}</span>
              </span>,
              c.hitRate === null ? "n/a" : `${Math.round(c.hitRate * 100)}%`,
              <span key="b">{net(c.backers.net, c.backers.spent)}</span>,
              <span key="f">{net(c.faders.net, c.faders.spent)}</span>,
              String(c.calls),
              `${Math.round(c.volume).toLocaleString("en-US")} mUSDC`,
            ]) ?? (error ? [] : null)
          }
          empty={filtered ? "No creators match these filters." : "Nobody here yet."}
          note={
            error
              ? `Could not load the leaderboard: ${error}`
              : "Backers won: what everyone who sided with the creator got back (paid out plus still claimable) minus what they paid, on finished markets. Faders: the same for the other side. Wallets that bet nearly equally on both sides count in neither. Only calls listed here, whoever listed them."
          }
        />
      ) : (
        <Table
          head={["#", "Trader", "P&L", "Markets", "Won", "Paid in"]}
          tips={{ 2: "Paid out plus still claimable, minus paid in, in mUSDC on finished markets.", 4: "Finished markets where this wallet came out ahead." }}
          sortable={{ 2: "pnl", 3: "markets", 4: "won", 5: "spent" }}
          active={traderSort}
          onSort={(k) => setTraderSort(k as TraderSort)}
          rows={
            traders?.map((r, i) => [
              <span key="i" className="text-paper-3">{i + 1}</span>,
              <TraderLink key="o" wallet={r.wallet} className="text-paper hover:underline">
                <TraderLabel wallet={r.wallet} />
                {r.wallet === me && <span className="label ml-2 text-back">you</span>}
              </TraderLink>,
              <span key="p" className={r.pnl >= 0 ? "text-up" : "text-down"}>{signed(r.pnl)}</span>,
              String(r.markets),
              String(r.won),
              r.spent.toFixed(2),
            ]) ?? (error ? [] : null)
          }
          empty={mineOnly && me ? "Your wallet has no finished markets yet." : filtered ? "No traders match these filters." : "Nobody here yet."}
          note={error ? `Could not load the leaderboard: ${error}` : "P&L in mUSDC on finished markets: paid out plus still claimable, minus paid in, across pre-market orders and trades. Voided markets are left out."}
        />
      )}
    </div>
  );
}

function Segment<K extends string | number>({ label, options, value, onChange }: { label: string; options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <span className="flex items-center gap-2">
      <span className="label">{label}</span>
      <span className="flex overflow-hidden rounded-full border border-rule">
        {options.map((o) => (
          <button
            key={o.key}
            aria-pressed={value === o.key}
            onClick={() => onChange(o.key)}
            className={`px-2.5 py-1 ${value === o.key ? "bg-ink-3 text-paper" : "text-paper-3 hover:text-paper"}`}
          >
            {o.label}
          </button>
        ))}
      </span>
    </span>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`rounded-full border px-2.5 py-1 ${on ? "border-back/50 bg-back/10 text-back" : "border-rule text-paper-3 hover:text-paper"}`}
    >
      {on ? "✓ " : ""}
      {children}
    </button>
  );
}

function Table({
  head,
  tips = {},
  rows,
  note,
  empty,
  sortable,
  active,
  onSort,
}: {
  head: string[];
  /** Column index to a short explanation shown in an "i" beside that header. */
  tips?: Record<number, string>;
  rows: ReactNode[][] | null;
  note: string;
  empty: string;
  /** Column index to the sort key a click on that header picks. */
  sortable: Record<number, string>;
  active: string;
  onSort: (key: string) => void;
}) {
  return (
    <div className="mt-6">
      <div className="overflow-x-auto">
        <table className="num w-full min-w-[560px] text-sm">
          <thead>
            <tr className="label border-b border-rule text-left">
              {head.map((h, i) => {
                const key = sortable[i];
                const on = key === active;
                return (
                  <th key={h} className={`py-2 font-normal ${i > 1 ? "text-right" : ""}`} aria-sort={on ? "descending" : undefined}>
                    {key ? (
                      <button onClick={() => onSort(key)} className={`inline-flex items-center gap-1 uppercase ${on ? "text-paper" : "hover:text-paper-2"}`}>
                        {h}
                        <span aria-hidden className={on ? "" : "opacity-0"}>↓</span>
                      </button>
                    ) : (
                      h
                    )}
                    {tips[i] && <Info>{tips[i]}</Info>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {!rows ? (
              <tr><td colSpan={head.length} className="label py-6">Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={head.length} className="py-6 text-paper-2">{empty}</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className={`py-3 ${j > 1 ? "text-right" : ""} ${j === 0 ? "w-10" : ""}`}>{c}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-paper-3">{note}</p>
    </div>
  );
}
