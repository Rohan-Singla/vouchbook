"use client";
import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLeaderboard } from "@/lib/leaderboard";
import type { Take } from "@/lib/takes";
import { useTakes } from "@/lib/use-takes";
import { creatorFeeOf } from "@backtake/shared";
import { signed } from "@/lib/format";
import { compact, joined, useProfile } from "@/lib/creator";
import { CreatorCalls } from "./creator-calls";
import { MarketCard } from "./market-card";

interface Post {
  id: string;
  likes: number;
  replies: number;
  createdAt: string;
  author: { handle: string; name: string; avatar: string | null; verified: boolean };
}

const statusId = (url: string) => url.match(/\/status\/(\d+)/)?.[1] ?? null;

/**
 * A creator's page: their record on Vouchbook (from chain) and the reach of the posts we listed
 * (from X's public embed data: followers and recent engagement, unofficial and best effort).
 */
export function CreatorRecord({ params }: { params: Promise<{ handle: string }> }) {
  const handle = decodeURIComponent(use(params).handle).replace(/^@/, "");
  const { takes } = useTakes();
  const mine = useMemo(() => takes?.filter((t) => t.handle.toLowerCase() === handle.toLowerCase()) ?? null, [takes, handle]);

  const [posts, setPosts] = useState<Post[] | null>(null);
  const ids = mine?.map((t) => statusId(t.postUrl)).filter((x): x is string => !!x).join(",");
  useEffect(() => {
    if (ids === undefined) return;
    let live = true;
    Promise.all(
      [...new Set(ids.split(",").filter(Boolean))].map((id) =>
        fetch(`/api/xpost?id=${id}`)
          .then((r) => (r.ok ? (r.json() as Promise<Post>) : null))
          .catch(() => null),
      ),
    ).then((all) => live && setPosts(all.filter((p): p is Post => p !== null)));
    return () => {
      live = false;
    };
  }, [ids]);

  const s = useMemo(() => (mine ? stats(mine) : null), [mine]);
  const { data: board, loading: pendingScore } = useLeaderboard(handle);
  const score = board?.creator ?? null;
  const { profile: x, loaded: xLoaded } = useProfile(handle);
  const profile = x ?? posts?.find((p) => p.author.handle.toLowerCase() === handle.toLowerCase())?.author ?? null;
  const reach = posts && posts.length
    ? {
        likes: posts.reduce((n, p) => n + p.likes, 0) / posts.length,
        replies: posts.reduce((n, p) => n + p.replies, 0) / posts.length,
        top: Math.max(...posts.map((p) => p.likes)),
      }
    : null;

  return (
    <div className="py-10">
      <header className="flex items-center gap-4">
        {profile?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.avatar} alt="" width={64} height={64} className="size-16 rounded-full border border-rule" />
        ) : (
          <span className="grid size-16 place-items-center rounded-full border border-rule bg-ink-2 font-serif text-2xl italic">
            {handle.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            {profile?.name ?? `@${handle}`}{" "}
            {profile?.verified && <span className="text-xl text-back" title="Verified on X">✓</span>}
          </h1>
          <p className="mt-1 text-sm text-paper-2">
            <a href={`https://x.com/${handle}`} target="_blank" rel="noreferrer" className="hover:text-paper">
              @{handle} on X ↗
            </a>
            {x?.joined && <span className="text-paper-3"> · on X since {joined(x.joined)}</span>}
          </p>
          {x?.bio && <p className="mt-2 max-w-xl text-sm leading-snug text-paper-2">{x.bio}</p>}
        </div>
      </header>

      <CreatorCalls handle={handle} />

      <section className="mt-8">
        <h2 className="label">Markets on Vouchbook</h2>
        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule md:grid-cols-3 lg:grid-cols-6">
          <Tile k="Calls listed" v={s ? String(s.listed) : "…"} hint={s ? `${s.open} open now` : undefined} />
          <Tile
            k="Hit rate"
            v={s ? (s.settled ? `${Math.round((s.called / s.settled) * 100)}%` : "n/a") : "…"}
            hint={s ? `${s.called} called it, ${s.settled - s.called} missed` : undefined}
          />
          <Tile
            k="Market confidence"
            v={score?.avgConfidence != null ? `${Math.round(score.avgConfidence * 100)}%` : pendingScore ? "…" : "n/a"}
            hint="average chance the market gave them when trading opened"
          />
          <Tile
            k="Backers won"
            v={score?.backers.spent ? signed(score.backers.net) : pendingScore ? "…" : "n/a"}
            hint={score?.backers.spent ? `${score.backers.wallets} wallets paid in ${Math.round(score.backers.spent)} mUSDC` : "finished markets, orders and trades"}
            tone={score?.backers.spent ? (score.backers.net >= 0 ? "up" : "down") : undefined}
          />
          <Tile
            k="Faders won"
            v={score?.faders.spent ? signed(score.faders.net) : pendingScore ? "…" : "n/a"}
            hint={score?.faders.spent ? `${score.faders.wallets} wallets bet against them` : "the other side of the same markets"}
            tone={score?.faders.spent ? (score.faders.net >= 0 ? "up" : "down") : undefined}
          />
          <Tile
            k="Creator fees"
            v={s ? `${s.feeEarned.toFixed(2)}` : "…"}
            hint={s ? `mUSDC earned on right calls${s.feeAtStake > 0 ? `, ${s.feeAtStake.toFixed(2)} riding on open ones` : ""}. On mainnet @${handle} claims it by signing in with X; on devnet it is shown, not paid` : undefined}
          />
        </dl>
      </section>

      <section className="mt-8">
        <h2 className="label">Reach on X</h2>
        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule md:grid-cols-4">
          <Tile k="Followers" v={x ? compact(x.followers) : xLoaded ? "n/a" : "…"} hint={x ? `follows ${compact(x.following)}` : undefined} />
          <Tile k="Posts" v={x ? compact(x.posts) : xLoaded ? "n/a" : "…"} hint="all time" />
          <Tile
            k="Median likes"
            v={x?.recent ? compact(x.recent.medianLikes) : xLoaded ? "n/a" : "…"}
            hint={x?.recent ? `last ${x.recent.count} posts, top ${compact(x.recent.topLikes)}` : undefined}
          />
          <Tile
            k="Likes on listed calls"
            v={reach ? Math.round(reach.likes).toLocaleString() : posts ? "n/a" : "…"}
            hint={reach ? `average of ${posts!.length}, ${Math.round(reach.replies)} replies` : undefined}
          />
        </dl>
        <p className="mt-2 text-xs text-paper-3">
          {xLoaded && !x
            ? "X did not return this profile through its public embed data (new or quiet accounts often come back empty)."
            : "From the public data X serves to embedded timelines and posts. It is unofficial and can lag or change."}
        </p>
      </section>

      {s && s.byAsset.length > 0 && (
        <section className="mt-8">
          <h2 className="label border-b border-rule pb-3">By token</h2>
          <table className="num mt-2 w-full text-sm">
            <thead>
              <tr className="label text-left">
                <th className="py-2 font-normal">Token</th>
                <th className="py-2 text-right font-normal">Calls</th>
                <th className="py-2 text-right font-normal">Resolved</th>
                <th className="py-2 text-right font-normal">Called it</th>
                <th className="py-2 text-right font-normal">Volume</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {s.byAsset.map((r) => (
                <tr key={r.asset}>
                  <td className="py-2.5">{r.asset}</td>
                  <td className="py-2.5 text-right">{r.calls}</td>
                  <td className="py-2.5 text-right">{r.settled}</td>
                  <td className="py-2.5 text-right">{r.settled ? `${r.called} (${Math.round((r.called / r.settled) * 100)}%)` : "n/a"}</td>
                  <td className="py-2.5 text-right">{Math.round(r.staked).toLocaleString()} mUSDC</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <p className="mt-6 max-w-2xl text-xs leading-relaxed text-paper-3">
        Only the calls listed on Vouchbook. This is not a measure of the creator&apos;s overall forecasting record.
      </p>

      <section className="mt-10">
        <h2 className="label border-b border-rule pb-3">Markets</h2>
        {mine && mine.length === 0 ? (
          <p className="mt-4 text-sm text-paper-2">
            No markets for @{handle} yet. <Link href="/create" className="underline underline-offset-2">Create one</Link>.
          </p>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mine?.map((t) => <MarketCard key={t.id} take={t} takes={takes ?? undefined} />)}
          </div>
        )}
      </section>
    </div>
  );
}

function stats(takes: Take[]) {
  const settled = takes.filter((t) => t.resolution);
  const called = settled.filter((t) => t.resolution!.outcome === t.creatorSide).length;

  const by = new Map<string, { asset: string; calls: number; settled: number; called: number; staked: number }>();
  for (const t of takes) {
    const r = by.get(t.asset) ?? { asset: t.asset, calls: 0, settled: 0, called: 0, staked: 0 };
    r.calls += 1;
    r.staked += t.backTotal + t.fadeTotal;
    if (t.resolution) {
      r.settled += 1;
      if (t.resolution.outcome === t.creatorSide) r.called += 1;
    }
    by.set(t.asset, r);
  }
  // Creator fee: earned on calls that came true, at stake on markets still running.
  const feeEarned = settled.filter((t) => t.resolution!.outcome === t.creatorSide).reduce((n, t) => n + creatorFeeOf(t.tradedUsdc), 0);
  const feeAtStake = takes.filter((t) => !t.resolution && ["live", "observing", "resolving"].includes(t.phase)).reduce((n, t) => n + creatorFeeOf(t.tradedUsdc), 0);
  return {
    feeEarned,
    feeAtStake,
    listed: takes.length,
    open: takes.filter((t) => ["challenge", "launching", "live", "observing", "resolving"].includes(t.phase)).length,
    settled: settled.length,
    called,
    byAsset: [...by.values()].sort((a, b) => b.calls - a.calls),
  };
}

function Tile({ k, v, hint, tone }: { k: string; v: string; hint?: string; tone?: "up" | "down" }) {
  return (
    <div className="bg-ink-2 px-4 py-4">
      <dt className="label">{k}</dt>
      <dd className={`num mt-2 text-xl ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-paper"}`}>{v}</dd>
      {hint && <p className="mt-1 text-[11px] leading-snug text-paper-3">{hint}</p>}
    </div>
  );
}
