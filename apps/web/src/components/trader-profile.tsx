"use client";
import { marketPath } from "@/lib/market-path";
import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usesPool } from "@backtake/shared";
import { explorer } from "@/lib/chain";
import { ago, musdc, shortAddr, shortTime, signed, usd } from "@/lib/format";
import { usePool } from "@/lib/pool";
import { questionOf, type Take } from "@/lib/takes";
import { useNow, useTakes } from "@/lib/use-takes";
import { useLive } from "@/lib/live";
import { AssetBadge } from "./asset-badge";
import { useBookmarks, useFollows } from "@/lib/follows";
import { useWallet } from "@/lib/wallet";
import { tailHref, tailable } from "@/lib/tail";

interface Profile {
  name: { handle: string; avatar: string | null } | null;
  wallets: string[];
  rank: number | null;
  ranked: number;
  totals: { pnl: number; spent: number; markets: number; won: number };
  results: { takeId: number; creator: string; side: "back" | "fade" | "both"; spent: number; net: number }[];
  trades: { sig: string; wallet: string; ts: number; takeId: number; kind: string; action: "back" | "fade" | null; usdc: number; shares: number }[];
}

const verb: Record<string, string> = { order: "Pre-market order", buy: "Bought", sell: "Sold", claim: "Claimed", refund: "Refunded", redeem: "Redeemed" };
const PAID_IN = new Set(["order", "buy"]);

/**
 * A trader's page, by X handle (when they chose to show it) or wallet: their record on finished
 * markets, the coins they trade with live CoinGecko prices, and their latest activity.
 */
export function TraderProfile({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent(use(params).id).replace(/^@/, "");
  const [p, setP] = useState<Profile | null>(null);
  const [missing, setMissing] = useState(false);
  const [tick, setTick] = useState(0);
  const me = useWallet().publicKey?.toBase58() ?? null;
  useLive("markets", () => setTick((n) => n + 1));
  useEffect(() => {
    let live = true;
    // A burst of trades refetches once.
    const t = setTimeout(
      () =>
        fetch(`/api/trader?id=${encodeURIComponent(id)}`, { cache: "no-store" })
          .then(async (r) => {
            if (!live) return;
            if (r.status === 404) return setMissing(true);
            if (r.ok) setP((await r.json()) as Profile);
          })
          .catch(() => {}),
      tick ? 1000 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [id, tick]);

  const { takes } = useTakes();
  const byId = useMemo(() => new Map((takes ?? []).map((t) => [t.id, t])), [takes]);
  const now = useNow();

  // Coins by how much this trader put on them, from orders and buys.
  const coins = useMemo(() => {
    if (!p) return null;
    const by = new Map<string, { take: Take; paid: number; markets: Set<number> }>();
    for (const t of p.trades) {
      const take = byId.get(t.takeId);
      if (!take || !PAID_IN.has(t.kind)) continue;
      const key = take.asset.toUpperCase();
      const c = by.get(key) ?? { take, paid: 0, markets: new Set<number>() };
      c.paid += t.usdc;
      c.markets.add(t.takeId);
      by.set(key, c);
    }
    return [...by.values()].sort((a, b) => b.paid - a.paid).slice(0, 6);
  }, [p, byId]);

  if (missing)
    return (
      <div className="py-16">
        <h1 className="text-2xl font-semibold">No trader found</h1>
        <p className="mt-2 text-sm text-paper-2">Nobody shows @{id} on their trades. Traders appear by handle only after they turn it on in their wallet menu.</p>
        <Link href="/leaderboard" className="mt-4 inline-block text-sm text-paper underline-offset-2 hover:underline">
          See the leaderboard
        </Link>
      </div>
    );
  if (!p) return <p className="label py-16">Loading trader…</p>;

  const title = p.name ? `@${p.name.handle}` : shortAddr(p.wallets[0]);
  const t = p.totals;
  return (
    <div className="py-10">
      <header className="flex items-center gap-4">
        {p.name?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.name.avatar.replace("_normal.", "_bigger.")} alt="" width={64} height={64} className="size-16 rounded-full border border-rule" />
        ) : (
          <span className="grid size-16 place-items-center rounded-full border border-rule bg-ink-2 font-serif text-2xl italic">{title.replace("@", "").slice(0, 1).toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-paper-2">
            {p.name && (
              <>
                <a href={`https://x.com/${p.name.handle}`} target="_blank" rel="noreferrer" className="hover:text-paper">
                  on X ↗
                </a>
                {" · "}
              </>
            )}
            {p.wallets.map((w, i) => (
              <span key={w}>
                {i > 0 && " · "}
                <CopyAddress wallet={w} />{" "}
                <a href={explorer("address", w)} target="_blank" rel="noreferrer" className="text-paper-3 hover:text-paper">
                  Solscan ↗
                </a>
              </span>
            ))}
          </p>
        </div>
        <FollowButton wallets={p.wallets} />
      </header>

      <section className="mt-8">
        <h2 className="label">Record on finished markets</h2>
        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule md:grid-cols-5">
          <Tile k="P&L" v={t.markets ? signed(t.pnl) : "n/a"} hint="mUSDC, paid out and claimable minus paid in" tone={t.markets ? (t.pnl >= 0 ? "up" : "down") : undefined} />
          <Tile k="Win rate" v={t.markets ? `${Math.round((t.won / t.markets) * 100)}%` : "n/a"} hint={t.markets ? `${t.won} of ${t.markets} markets in profit` : "nothing finished yet"} />
          <Tile k="Markets" v={String(t.markets)} hint="finished, with money in" />
          <Tile k="Paid in" v={t.spent.toFixed(2)} hint="mUSDC on finished markets" />
          <Tile
            k="Rank"
            v={p.rank ? `#${p.rank}` : "n/a"}
            hint={p.rank ? `of ${p.ranked} traders by P&L` : "ranked once a market finishes"}
            className="col-span-2 md:col-span-1"
          />
        </dl>
      </section>

      {coins && coins.length > 0 && (
        <section className="mt-8">
          <h2 className="label">Coins they trade</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {coins.map((c) => (
              <Coin key={c.take.asset} take={c.take} paid={c.paid} markets={c.markets.size} />
            ))}
          </ul>
          <p className="mt-2 text-xs text-paper-3">Live prices from CoinGecko.</p>
        </section>
      )}

      {p.results.length > 0 && (
        <section className="mt-8">
          <h2 className="label">Finished markets</h2>
          <ul className="mt-3 divide-y divide-rule rounded-[8px] border border-rule">
            {p.results.map((r) => {
              const take = byId.get(r.takeId);
              return (
                <li key={r.takeId} className="flex items-center gap-3 px-4 py-3 text-sm">
                  {take && <AssetBadge take={take} size={28} />}
                  <Link href={marketPath(r.takeId)} className="min-w-0 flex-1 truncate text-paper-2 hover:text-paper">
                    <span className={r.side === "fade" ? "text-fade" : r.side === "back" ? "text-back" : "text-paper-3"}>
                      {r.side === "back" ? "Backed" : r.side === "fade" ? "Faded" : "Hedged"}
                    </span>{" "}
                    @{r.creator}
                    {take && <span className="text-paper-3"> · {questionOf(take, usd, shortTime)}</span>}
                  </Link>
                  <span className="num shrink-0 text-paper-3">{r.spent.toFixed(2)} in</span>
                  <span className={`num w-20 shrink-0 text-right ${r.net >= 0 ? "text-up" : "text-down"}`}>{signed(r.net)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h2 className="label">Latest activity</h2>
        {p.trades.length ? (
          <ul className="mt-3 divide-y divide-rule rounded-[8px] border border-rule">
            {p.trades.slice(0, 50).map((tr, i) => {
              const take = byId.get(tr.takeId);
              const tone = tr.action === "fade" ? "text-fade" : tr.action === "back" ? "text-back" : "text-paper-2";
              return (
                <li key={`${tr.sig}-${i}`} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-[13px]">
                  <Link href={marketPath(tr.takeId)} className="min-w-0 truncate text-paper-2 hover:text-paper">
                    <span className={tone}>
                      {verb[tr.kind] ?? tr.kind}
                      {tr.action && (tr.kind === "order" || tr.kind === "buy" || tr.kind === "sell") ? ` ${tr.action === "back" ? "Back" : "Fade"}` : ""}
                    </span>{" "}
                    on #{tr.takeId} {take ? `@${take.handle} ${take.asset}` : ""}
                  </Link>
                  <span className="flex shrink-0 items-baseline gap-3">
                    {take && (take.phase === "challenge" || take.phase === "live") && tailable(tr.kind, tr.action, tr.wallet, me) && (
                      <Link
                        href={tailHref(tr.takeId, tr.action, tr.usdc, tr.wallet)}
                        className="label rounded-[2px] border border-rule px-1.5 py-0.5 text-paper hover:border-paper-3"
                      >
                        Tail
                      </Link>
                    )}
                    <a href={explorer("tx", tr.sig)} target="_blank" rel="noreferrer" className="num text-paper-3 hover:text-paper">
                      {musdc(tr.usdc)} · {ago(tr.ts, now)}
                    </a>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-paper-2">No trades yet.</p>
        )}
      </section>
    </div>
  );
}

/**
 * Follow: a browser notification each time this trader bets, with a link to tail it. Follows every
 * wallet they show the handle on. Turns on notifications first if they are off.
 */
/** The address, copied on click. Leaving the app (Solscan) is its own, labelled link beside it. */
function CopyAddress({ wallet }: { wallet: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => navigator.clipboard?.writeText(wallet).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
      title="Copy address"
      className="num hover:text-paper"
    >
      {copied ? "copied" : shortAddr(wallet)}
    </button>
  );
}

/** Follow puts their bets in your bell; Save just keeps them on your profile page. */
function FollowButton({ wallets }: { wallets: string[] }) {
  const me = useWallet().publicKey?.toBase58() ?? null;
  const { following, follow } = useFollows(me);
  const { saved, save } = useBookmarks(me);
  const [busy, setBusy] = useState<"follow" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!me || wallets.includes(me)) return null;
  const on = wallets.every((w) => following.has(w));
  const kept = wallets.every((w) => saved.has(w));
  const run = async (what: "follow" | "save", fn: (w: string) => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      for (const w of wallets) await fn(w);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="shrink-0 text-right">
      <div className="flex justify-end gap-2">
        <button
          disabled={!!busy}
          onClick={() => run("save", (w) => save(w, !kept))}
          aria-pressed={kept}
          title={kept ? "Remove from saved traders" : "Save to your profile"}
          className={`grid size-9 place-items-center rounded-full border ${kept ? "border-gold/50 text-gold" : "border-rule text-paper-2 hover:border-paper-3"} disabled:opacity-50`}
        >
          <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill={kept ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
            <path d="M4 2.5h8v11l-4-2.8-4 2.8z" />
          </svg>
        </button>
        <button
          disabled={!!busy}
          onClick={() => run("follow", (w) => follow(w, !on))}
          className={`rounded-full px-4 py-2 text-sm font-semibold ${on ? "border border-rule text-paper-2 hover:border-paper-3" : "bg-paper text-ink"} disabled:opacity-50`}
        >
          {busy === "follow" ? "…" : on ? "Following" : "Follow"}
        </button>
      </div>
      <p className="mt-1 max-w-[220px] text-[11px] leading-snug text-paper-3">
        {error ?? (busy === "save" ? "Saving…" : on ? "Their bets show up in your bell." : kept ? "Saved to your profile." : "See their bets in your bell, with a Tail link.")}
      </p>
    </div>
  );
}

/** One coin: CoinGecko logo, live price and 24h move, and what this trader put on it. */
function Coin({ take, paid, markets }: { take: Take; paid: number; markets: number }) {
  const pool = usePool(take.network, usesPool(take.kind) ? take.pool : "");
  const ch = pool?.change24h;
  return (
    <li className="flex items-center gap-3 rounded-[8px] border border-rule bg-ink-2 px-4 py-3">
      <AssetBadge take={take} size={36} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-paper">
          {take.asset}
          {pool?.priceUsd != null && (
            <span className="num ml-2 text-paper-2">
              ${pool.priceUsd.toLocaleString("en-US", { maximumSignificantDigits: 5 })}
              {ch != null && <span className={`ml-1.5 ${ch >= 0 ? "text-up" : "text-down"}`}>{`${ch >= 0 ? "+" : ""}${ch.toFixed(1)}%`}</span>}
            </span>
          )}
        </p>
        <p className="num mt-0.5 text-xs text-paper-3">
          {musdc(paid)} on {markets} market{markets === 1 ? "" : "s"}
        </p>
      </div>
    </li>
  );
}

function Tile({ k, v, hint, tone, className = "" }: { k: string; v: string; hint?: string; tone?: "up" | "down"; className?: string }) {
  return (
    <div className={`bg-ink-2 px-4 py-4 ${className}`}>
      <dt className="label">{k}</dt>
      <dd className={`num mt-2 text-xl ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-paper"}`}>{v}</dd>
      {hint && <p className="mt-1 text-[11px] leading-snug text-paper-3">{hint}</p>}
    </div>
  );
}
