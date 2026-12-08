"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { SPRING } from "@/components/motion";
import { cleanQuote, shortAddr, shortTime, usd } from "@/lib/format";
import { fetchTakes, questionOf, type Take } from "@/lib/takes";
import { useTraderNames } from "@/lib/trader-names";
import { useModeration } from "@/lib/use-moderation";
import type { TraderScore } from "@/lib/leaderboard";
import { AssetBadge } from "./asset-badge";
import { PHASE_LABEL } from "./phase";
import { TraderAvatar } from "./trader-label";

/** Rows per group, so one long group does not push the others off screen. */
const PER_GROUP = 6;

interface Hit {
  key: string;
  href: string;
  group: "Markets" | "Traders" | "Creators";
  node: React.ReactNode;
}

const isAddress = (s: string) => {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  try {
    return new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
};

function SearchIcon() {
  return (
    <svg aria-hidden width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </svg>
  );
}

/**
 * Search across markets (creator, coin, quote, #id), traders (X handle or address) and creators.
 * Opens from the header or with Cmd/Ctrl+K; arrows move, Enter opens. A pasted wallet address goes
 * straight to that trader's page even if they never traded.
 */
export function Search() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [takes, setTakes] = useState<Take[] | null>(null);
  const [traders, setTraders] = useState<TraderScore[]>([]);
  const names = useTraderNames();
  const { hidden } = useModeration();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // Loaded on open, so pages that never search pay nothing for it.
  useEffect(() => {
    if (!open) return;
    setQ("");
    setSel(0);
    setTimeout(() => input.current?.focus(), 0);
    fetchTakes().then(setTakes).catch(() => setTakes([]));
    fetch("/api/leaderboard")
      .then((r) => (r.ok ? r.json() : { traders: [] }))
      .then((b: { traders?: TraderScore[] }) => setTraders(b.traders ?? []))
      .catch(() => {});
  }, [open]);

  const hits = useMemo((): Hit[] => {
    const s = q.trim().toLowerCase().replace(/^@/, "");
    if (!s) return [];
    const out: Hit[] = [];
    const raw = q.trim();
    if (isAddress(raw))
      out.push({ key: `addr:${raw}`, href: `/trader/${raw}`, group: "Traders", node: <TraderRow wallet={raw} sub="Open this wallet's trader page" /> });

    const id = /^#?(\d{1,6})$/.exec(s)?.[1];
    const hiddenIds = new Set(hidden.map((h) => h.takeId));
    const listed = (takes ?? []).filter((t) => !hiddenIds.has(t.id));
    const markets = listed
      .filter((t) => (id ? t.id === Number(id) : [t.handle, t.asset, t.assetRaw, cleanQuote(t.quote)].some((f) => f.toLowerCase().includes(s))))
      .sort((a, b) => Number(b.phase === "live" || b.phase === "challenge") - Number(a.phase === "live" || a.phase === "challenge") || b.id - a.id)
      .slice(0, PER_GROUP);
    for (const t of markets)
      out.push({
        key: `m:${t.id}`,
        href: `/take/${t.id}`,
        group: "Markets",
        node: (
          <>
            <AssetBadge take={t} size={28} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-paper">{questionOf(t, usd, shortTime)}</span>
              <span className="block truncate text-xs text-paper-3">
                @{t.handle} · #{t.id} · {PHASE_LABEL[t.phase]}
              </span>
            </span>
          </>
        ),
      });

    // Traders: everyone with a score, plus anyone showing an X handle.
    const wallets = new Set([...traders.map((t) => t.wallet), ...Object.keys(names)]);
    const pnl = new Map(traders.map((t) => [t.wallet, t.pnl]));
    let n = 0;
    for (const w of wallets) {
      if (n >= PER_GROUP || w === raw) continue;
      const handle = names[w]?.handle.toLowerCase();
      if (!(handle?.includes(s) || w.toLowerCase().startsWith(s))) continue;
      const p = pnl.get(w);
      out.push({ key: `t:${w}`, href: `/trader/${names[w] ? `@${names[w].handle}` : w}`, group: "Traders", node: <TraderRow wallet={w} sub={p === undefined ? "Trader" : `${p >= 0 ? "+" : ""}${p.toFixed(2)} mUSDC on finished markets`} /> });
      n++;
    }

    const creators = new Map<string, number>();
    for (const t of listed) if (t.handle.toLowerCase().includes(s)) creators.set(t.handle, (creators.get(t.handle) ?? 0) + 1);
    for (const [h, calls] of [...creators].sort((a, b) => b[1] - a[1]).slice(0, PER_GROUP))
      out.push({
        key: `c:${h}`,
        href: `/creator/${h}`,
        group: "Creators",
        node: (
          <>
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-ink-3 text-xs text-paper-2">@</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-paper">@{h}</span>
              <span className="block text-xs text-paper-3">
                {calls} call{calls === 1 ? "" : "s"} listed
              </span>
            </span>
          </>
        ),
      });
    // In the order they are drawn, so the arrow keys and Enter follow the screen.
    const order = ["Markets", "Traders", "Creators"];
    return out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  }, [q, takes, traders, names, hidden]);

  // A new list (typing, or results arriving) starts at its first row.
  useEffect(() => setSel(0), [hits]);

  const go = (h: Hit | undefined) => {
    if (!h) return;
    setOpen(false);
    router.push(h.href);
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Search"
        className="flex h-8 min-w-0 items-center gap-2 rounded-[4px] border border-rule px-2 text-paper-2 hover:border-paper-3 hover:text-paper lg:w-full lg:max-w-64 lg:px-2.5"
      >
        <SearchIcon />
        <span className="hidden text-sm lg:inline">Search</span>
        <kbd className="num ml-auto hidden text-[10px] text-paper-3 lg:inline">⌘K</kbd>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-50 bg-ink/70 px-4 pt-[12vh] backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-label="Search"
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
              transition={SPRING.popup}
              className="mx-auto w-full max-w-xl overflow-hidden rounded-[10px] border border-rule bg-ink-2 shadow-[0_24px_64px_rgba(0,0,0,0.4)]"
            >
              <div className="flex items-center gap-3 border-b border-rule px-4">
                <span className="text-paper-3">
                  <SearchIcon />
                </span>
                <input
                  ref={input}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") (e.preventDefault(), setSel((i) => Math.min(i + 1, hits.length - 1)));
                    else if (e.key === "ArrowUp") (e.preventDefault(), setSel((i) => Math.max(i - 1, 0)));
                    else if (e.key === "Enter" && takes) go(hits[sel]);
                  }}
                  placeholder="Markets, traders, creators, #id or a wallet"
                  className="h-12 flex-1 bg-transparent text-[15px] text-paper outline-none placeholder:text-paper-3"
                />
                <kbd className="num text-[10px] text-paper-3">esc</kbd>
              </div>
              <div className="max-h-[55vh] overflow-y-auto">
                {!q.trim() ? (
                  <p className="px-4 py-5 text-sm text-paper-3">
                    Try <span className="text-paper-2">SOL</span>, a creator like <span className="text-paper-2">@{takes?.[0]?.handle ?? "creator"}</span>, or{" "}
                    <span className="text-paper-2">#12</span>.
                  </p>
                ) : !takes ? (
                  <p className="px-4 py-5 text-sm text-paper-3">Loading…</p>
                ) : hits.length === 0 ? (
                  <p className="px-4 py-5 text-sm text-paper-3">Nothing matches “{q.trim()}”.</p>
                ) : (
                  (["Markets", "Traders", "Creators"] as const).map((g) => {
                    const rows = hits.filter((h) => h.group === g);
                    if (!rows.length) return null;
                    return (
                      <div key={g} className="py-1.5">
                        <p className="label px-4 py-1.5">{g}</p>
                        {rows.map((h) => {
                          const i = hits.indexOf(h);
                          return (
                            <Link
                              key={h.key}
                              href={h.href}
                              onClick={() => setOpen(false)}
                              onMouseEnter={() => setSel(i)}
                              className={`flex items-center gap-3 px-4 py-2 ${i === sel ? "bg-ink-3" : ""}`}
                            >
                              {h.node}
                            </Link>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function TraderRow({ wallet, sub }: { wallet: string; sub: string }) {
  const name = useTraderNames()[wallet];
  return (
    <>
      <TraderAvatar wallet={wallet} size={28} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-paper">{name ? `@${name.handle}` : <span className="num">{shortAddr(wallet)}</span>}</span>
        <span className="block truncate text-xs text-paper-3">{sub}</span>
      </span>
    </>
  );
}
