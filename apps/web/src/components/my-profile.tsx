"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Note } from "@backtake/shared";
import { ago, shortAddr, signed } from "@/lib/format";
import { useBookmarks, useFollows } from "@/lib/follows";
import { useLive } from "@/lib/live";
import { useTraderNames } from "@/lib/trader-names";
import { useWallet } from "@/lib/wallet";
import { useConnectWallet } from "./connect-wallet";
import { TraderAvatar, TraderLink } from "./trader-label";

interface Summary {
  rank: number | null;
  ranked: number;
  totals: { pnl: number; spent: number; markets: number; won: number };
}


/**
 * Your own corner: who you are on Vouchbook, the traders you follow and saved, and what happened
 * lately. Everything here hangs off the connected wallet.
 */
export function MyProfile() {
  const w = useWallet();
  const connect = useConnectWallet();
  const me = w.publicKey?.toBase58() ?? null;
  const name = useTraderNames()[me ?? ""];
  const follows = useFollows(me);
  const bookmarks = useBookmarks(me);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [tick, setTick] = useState(0);
  const now = Math.floor(Date.now() / 1000);

  useLive(me ? `notify:${me}` : null, () => setTick((t) => t + 1));
  // A different wallet starts blank; a new notification refetches over what is on screen.
  useEffect(() => {
    setSummary(null);
    setNotes(null);
  }, [me]);
  useEffect(() => {
    if (!me) return;
    let stale = false;
    fetch(`/api/trader?id=${me}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: Summary | null) => !stale && setSummary(b))
      .catch(() => {});
    fetch(`/api/notifications?wallet=${me}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((b: { items: Note[] }) => !stale && setNotes(b.items))
      .catch(() => !stale && setNotes([]));
    return () => {
      stale = true;
    };
  }, [me, tick]);

  if (!me)
    return (
      <div className="mx-auto max-w-md py-24 text-center">
        <h1 className="font-serif text-4xl italic">Your profile</h1>
        <p className="mt-3 text-sm text-paper-2">Connect a wallet to see the traders you follow and saved, and everything that happened to your bets.</p>
        <button onClick={connect} className="mt-6 rounded-[4px] bg-back px-5 py-3 text-sm font-semibold text-on-accent hover:bg-back/90">
          Connect wallet
        </button>
      </div>
    );

  const t = summary?.totals;
  return (
    <div className="py-10">
      <header className="flex flex-wrap items-center gap-4">
        <TraderAvatar wallet={me} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-semibold tracking-tight">{name ? `@${name.handle}` : shortAddr(me)}</h1>
          <p className="mt-1 text-sm text-paper-2">
            {name ? <span className="num">{shortAddr(me)}</span> : "Your handle is hidden. Show it from the wallet menu."}
            {" · "}
            <Link href={`/trader/${me}`} className="hover:text-paper">
              Public page
            </Link>
            {" · "}
            <Link href="/portfolio" className="hover:text-paper">
              Positions
            </Link>
          </p>
        </div>
        <p className="num text-right text-sm text-paper-2">
          <span className="block text-2xl text-paper">{w.balances ? Math.floor(w.balances.usdc).toLocaleString("en-US") : "0"}</span>
          mUSDC to trade
        </p>
      </header>

      <p className="num mt-6 flex flex-wrap gap-x-6 gap-y-1 border-y border-rule py-3 text-sm text-paper-2">
        <span>
          P&amp;L <span className={!t?.markets ? "text-paper-3" : t.pnl >= 0 ? "text-up" : "text-down"}>{t?.markets ? signed(t.pnl) : "n/a"}</span>
        </span>
        <span>
          Won <span className="text-paper">{t ? `${t.won} of ${t.markets}` : "0"}</span>
        </span>
        <span>
          Rank <span className="text-paper">{summary?.rank ? `#${summary.rank} of ${summary.ranked}` : "unranked"}</span>
        </span>
        <span>
          Following <span className="text-paper">{follows.list?.length ?? 0}</span>
        </span>
        <span>
          Saved <span className="text-paper">{bookmarks.list?.length ?? 0}</span>
        </span>
      </p>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="space-y-8 lg:col-span-5">
          <TraderList
            title="Following"
            hint="Their bets land in your bell with a Tail link."
            empty="You follow nobody yet. Find someone on the leaderboard."
            wallets={follows.list}
            action="Unfollow"
            onRemove={(x) => follows.follow(x, false)}
          />
          <TraderList
            title="Saved traders"
            hint="Bookmarks: no notifications, just here when you want them."
            empty="Nothing saved. Press the bookmark on any trader's page."
            wallets={bookmarks.list}
            action="Remove"
            onRemove={(x) => bookmarks.save(x, false)}
          />
        </div>

        <section className="lg:col-span-7">
          <h2 className="label">Recently</h2>
          {!notes ? (
            <p className="mt-3 text-sm text-paper-3">Loading…</p>
          ) : notes.length === 0 ? (
            <p className="mt-3 text-sm text-paper-3">
              Nothing yet. Place a bet on{" "}
              <Link href="/markets" className="text-paper underline decoration-rule underline-offset-4">
                a market
              </Link>{" "}
              and it starts here.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-rule rounded-[8px] border border-rule">
              {notes.map((n) => (
                <li key={n.id}>
                  <Link href={n.url} className="flex items-baseline gap-3 px-4 py-3 hover:bg-ink-2">
                    <span className={`min-w-0 flex-1 text-sm ${n.kind === "received" ? "num text-up" : "text-paper"}`}>
                      {n.title}
                      <span className="block text-xs text-paper-2">{n.body}</span>
                    </span>
                    <span className="num shrink-0 text-[11px] text-paper-3">{ago(n.ts, now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function TraderList({
  title,
  hint,
  empty,
  wallets,
  action,
  onRemove,
}: {
  title: string;
  hint: string;
  empty: string;
  wallets: string[] | null;
  action: string;
  onRemove: (wallet: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <section>
      <h2 className="label">{title}</h2>
      <p className="mt-1 text-xs text-paper-3">{hint}</p>
      {!wallets ? (
        <p className="mt-3 text-sm text-paper-3">Loading…</p>
      ) : wallets.length === 0 ? (
        <p className="mt-3 text-sm text-paper-2">
          {empty.split("leaderboard")[0]}
          {empty.includes("leaderboard") && (
            <Link href="/leaderboard" className="text-paper underline decoration-rule underline-offset-4">
              leaderboard
            </Link>
          )}
          {empty.includes("leaderboard") ? "." : ""}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-rule rounded-[8px] border border-rule">
          {wallets.map((x) => (
            <li key={x} className="flex items-center gap-3 px-4 py-2.5">
              <TraderAvatar wallet={x} size={28} />
              <TraderLink wallet={x} className="min-w-0 flex-1 truncate text-sm text-paper hover:underline">
                <Handle wallet={x} />
              </TraderLink>
              <button
                disabled={busy === x}
                onClick={async () => {
                  setBusy(x);
                  await onRemove(x).catch(() => {});
                  setBusy(null);
                }}
                className="label shrink-0 text-paper-3 hover:text-paper disabled:opacity-40"
              >
                {busy === x ? "…" : action}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Handle({ wallet }: { wallet: string }) {
  const name = useTraderNames()[wallet];
  return name ? <>@{name.handle}</> : <span className="num">{shortAddr(wallet)}</span>;
}
