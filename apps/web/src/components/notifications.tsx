"use client";
import { Info } from "@/components/info";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Note, NoteKind } from "@backtake/shared";
import { SPRING } from "@/components/motion";
import { ago, musdc } from "@/lib/format";
import { useLive } from "@/lib/live";
import { RECEIVED_EVENT } from "@/lib/notes";
import { useWallet } from "@/lib/wallet";
import { TraderAvatar } from "./trader-label";

/** How long a toast stays up. */
const TOAST_MS = 6000;
/** Toasts on screen at once; older ones drop off. */
const MAX_TOASTS = 3;
/** Server and browser clocks can disagree by this much. */
const CLOCK_SLACK_SECS = 120;

// The mark beside a notification without a trader's face: what kind of thing happened.
const MARK: Record<NoteKind, [string, string]> = {
  received: ["+", "bg-up/15 text-up"],
  resolved: ["✓", "bg-sky/15 text-sky"],
  live: ["●", "bg-gold/15 text-gold"],
  voided: ["↺", "bg-paper-3/15 text-paper-2"],
  tailed: ["↗", "bg-back/15 text-back"],
  "you-tailed": ["↗", "bg-back/15 text-back"],
  "follow-bet": ["★", "bg-back/15 text-back"],
  against: ["⇄", "bg-fade/15 text-fade"],
};

function Mark({ n, size = 32 }: { n: Pick<Note, "kind" | "actor">; size?: number }) {
  if (n.actor) return <TraderAvatar wallet={n.actor} size={size} />;
  const [glyph, tone] = MARK[n.kind];
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full text-sm font-semibold ${tone}`} style={{ width: size, height: size }}>
      {glyph}
    </span>
  );
}

function BellIcon() {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6.5a4 4 0 0 1 8 0c0 3 1.2 4.3 1.7 4.8H2.3C2.8 10.8 4 9.5 4 6.5Z" />
      <path d="M6.5 13.3a1.6 1.6 0 0 0 3 0" />
    </svg>
  );
}

/**
 * The bell in the header: what happened to the connected wallet (mUSDC received, tails, bets from
 * traders it follows, bets against it, markets going live or resolving). New ones arrive over the
 * wallet's live topic and pop up as toasts in the corner; opening the bell marks them read.
 */
export function Notifications() {
  const w = useWallet();
  const me = w.status === "ready" ? (w.publicKey?.toBase58() ?? null) : null;
  const [items, setItems] = useState<Note[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState<Note[]>([]);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  // Ids already shown, so a refetch only toasts what is new. Null until the first load, which
  // never toasts: those were waiting from before this page opened.
  const known = useRef<Set<number> | null>(null);
  const openedAt = useRef(Math.floor(Date.now() / 1000));
  const current = useRef(me);
  current.current = me;
  const ref = useRef<HTMLDivElement>(null);

  // Notes that exist only in this tab (funding), per wallet. Funding lands while the wallet is still
  // setting up, before this component has a wallet to show, so they are kept here and shown once
  // that wallet is ready rather than dropped by the reset below.
  const local = useRef(new Map<string, Note[]>());
  const localUnread = useRef(0);
  const toast = useCallback((n: Note) => setToasts((t) => [n, ...t].slice(0, MAX_TOASTS)), []);

  const load = useCallback(async () => {
    if (!me) return;
    const res = await fetch(`/api/notifications?wallet=${me}`, { cache: "no-store" }).catch(() => null);
    if (current.current !== me) return;
    if (!res?.ok) {
      // The page is open either way: anything arriving from now on is news and gets its toast.
      known.current ??= new Set();
      return;
    }
    const body = (await res.json()) as { items: Note[]; unread: number };
    if (current.current !== me) return;
    // Oldest first, so the newest ends up on top when there are more than fit. Only notes from
    // after the page opened: a first load that failed must not replay old ones as news.
    if (known.current)
      for (const n of [...body.items].reverse()) if (!n.read && !known.current.has(n.id) && n.ts >= openedAt.current - CLOCK_SLACK_SECS) toast(n);
    // Added to, never replaced: a slower, older response must not forget an id and toast it again.
    known.current = new Set([...(known.current ?? []), ...body.items.map((n) => n.id)]);
    // Local notes (negative ids, from this tab) stay on top until the page reloads.
    setItems((prev) => [...prev.filter((n) => n.id < 0), ...body.items]);
    setUnread(body.unread + localUnread.current);
  }, [me, toast]);

  // Funding is announced by the browser itself: the faucet is not one of our chain events.
  useEffect(() => {
    const on = (e: Event) => {
      const { wallet, usdc } = (e as CustomEvent<{ wallet: string; usdc: number }>).detail;
      const n: Note = { id: -Date.now(), kind: "received", title: `+${musdc(usdc)}`, body: "Test mUSDC from the faucet landed in your wallet.", url: "/markets", actor: null, takeId: null, ts: Math.floor(Date.now() / 1000), read: false };
      local.current.set(wallet, [n, ...(local.current.get(wallet) ?? [])]);
      if (current.current !== wallet) return;
      localUnread.current += 1;
      setItems((prev) => [n, ...prev]);
      setUnread((u) => u + 1);
      toast(n);
    };
    window.addEventListener(RECEIVED_EVENT, on);
    return () => window.removeEventListener(RECEIVED_EVENT, on);
  }, [toast]);

  useEffect(() => {
    known.current = null;
    const mine = (me && local.current.get(me)) || [];
    localUnread.current = mine.filter((n) => !n.read).length;
    setItems(mine);
    setUnread(localUnread.current);
    // Funding that landed moments ago, while the wallet was being set up, still gets its toast.
    const recent = Math.floor(Date.now() / 1000) - TOAST_MS / 1000;
    setToasts(mine.filter((n) => !n.read && n.ts >= recent).slice(0, MAX_TOASTS));
    load();
  }, [load]);

  useLive(me ? `notify:${me}` : null, () => load());

  useEffect(() => {
    if (!toasts.length) return;
    const t = setTimeout(() => setToasts((all) => all.slice(0, -1)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toasts]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    if (!open) return;
    // An info bubble is drawn on the page body, outside this menu, but belongs to it.
    const close = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element).closest?.('[role="tooltip"]') && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!me) return null;

  const toggle = () => {
    setOpen((o) => !o);
    setNow(Math.floor(Date.now() / 1000));
    if (open || !unread) return;
    setUnread(0);
    localUnread.current = 0;
    setItems((all) => all.map((n) => ({ ...n, read: true })));
    local.current.set(me, (local.current.get(me) ?? []).map((n) => ({ ...n, read: true })));
    fetch("/api/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: me, read: true, ids: items.filter((n) => !n.read && n.id > 0).map((n) => n.id), oldest: items.filter((n) => n.id > 0).at(-1)?.id }) }).catch(() => {});
  };

  return (
    <div ref={ref} className="relative">
      <button
        onClick={toggle}
        aria-expanded={open}
        aria-label={unread ? `${unread} new notifications` : "Notifications"}
        className="relative grid size-8 place-items-center rounded-[4px] border border-rule text-paper-2 hover:border-paper-3 hover:text-paper"
      >
        <BellIcon />
        {unread > 0 && (
          <span className="num absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-back px-1 text-[10px] font-semibold leading-none text-on-accent">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={SPRING.settle}
            className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-[8px] border border-rule bg-ink-2 shadow-[0_12px_32px_rgba(0,0,0,0.25)]"
          >
            <p className="label flex items-center border-b border-rule px-4 py-3">
              What happened
              <Info>mUSDC received, tails of your bets and yours, bets from traders you follow, someone betting against you, and markets you hold going live or resolving.</Info>
            </p>
            {items.length === 0 ? (
              <p className="px-4 py-6 text-sm text-paper-3">
                Nothing yet. Trade, tail someone or follow a trader, and it shows up here.
              </p>
            ) : (
              <ul className="max-h-[60vh] divide-y divide-rule overflow-y-auto">
                {items.map((n) => (
                  <li key={n.id}>
                    <Link href={n.url} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-ink-3">
                      <Mark n={n} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`truncate text-sm ${n.kind === "received" ? "num text-up" : "text-paper"}`}>{n.title}</span>
                          <span className="num shrink-0 text-[11px] text-paper-3">{ago(n.ts, now)}</span>
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-paper-2">{n.body}</span>
                      </span>
                      {!n.read && <span aria-label="new" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-back" />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-4 z-40 flex w-[min(20rem,calc(100vw-2rem))] flex-col-reverse gap-2">
        <AnimatePresence initial={false}>
          {toasts.map((n) => (
            <motion.div
              key={n.id}
              layout
              initial={{ opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16, transition: { duration: 0.15 } }}
              transition={SPRING.settle}
              className="pointer-events-auto"
            >
              <Link
                href={n.url}
                onClick={() => setToasts((t) => t.filter((x) => x.id !== n.id))}
                className="flex items-center gap-3 rounded-[8px] border border-rule bg-ink-2 px-3.5 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.3)] hover:border-paper-3"
              >
                <Mark n={n} size={28} />
                <span className="min-w-0">
                  <span className={`block truncate text-sm font-medium ${n.kind === "received" ? "num text-up" : "text-paper"}`}>{n.title}</span>
                  <span className="block truncate text-xs text-paper-2">{n.body}</span>
                </span>
              </Link>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
