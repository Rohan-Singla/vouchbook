"use client";
import { Info } from "@/components/info";
import Link from "next/link";
import { useMemo } from "react";
import type { Activity } from "@/lib/activity";
import { tailHref } from "@/lib/tail";
import type { Take } from "@/lib/takes";
import { useWallet } from "@/lib/wallet";
import { TraderAvatar, TraderLabel, TraderLink } from "./trader-label";

const SHOWN = 5;

interface Seat {
  wallet: string;
  usdc: number;
}

/**
 * Who is on each side, by what they still have in (pre-market orders and live shares at cost), biggest first. The
 * point of a market on someone's call is the crowd around it: this puts the crowd next to the call.
 */
export function TheRoom({ take, activity }: { take: Take; activity: Activity[] | null }) {
  const me = useWallet().publicKey?.toBase58() ?? null;
  const sides = useMemo(() => {
    // Per wallet and side: pre-market orders (they cannot be sold), and live buys held as cost and
    // shares. A sell gives up shares, and with them the same fraction of what those buys cost, so
    // a wallet that sold out of a side leaves the room.
    type Stake = { orders: number; cost: number; shares: number };
    const by = { back: new Map<string, Stake>(), fade: new Map<string, Stake>() };
    // Oldest first. The API sends newest first by slot; timestamps are only to the second, so a
    // buy and its sell in the same second must keep the chain's order, not be sorted by time.
    for (const a of [...(activity ?? [])].reverse()) {
      if (!a.wallet) continue;
      // A refund returns the wallet's pre-market orders on both sides; a redeem swaps pairs, one
      // share of each side, back for mUSDC.
      if (a.kind === "refund" || a.kind === "redeem") {
        for (const m of [by.back, by.fade]) {
          const s = m.get(a.wallet);
          if (!s) continue;
          if (a.kind === "refund") s.orders = 0;
          else if (s.shares > 0) {
            const kept = Math.max(0, s.shares - a.shares) / s.shares;
            s.cost *= kept;
            s.shares *= kept;
          }
        }
        continue;
      }
      if (!a.action || (a.kind !== "order" && a.kind !== "buy" && a.kind !== "sell")) continue;
      const m = by[a.action];
      const s = m.get(a.wallet) ?? { orders: 0, cost: 0, shares: 0 };
      if (a.kind === "order") s.orders += a.usdc;
      else if (a.kind === "buy") {
        s.cost += a.usdc;
        s.shares += a.shares;
      } else if (s.shares > 0) {
        const kept = Math.max(0, s.shares - a.shares) / s.shares;
        s.cost *= kept;
        s.shares *= kept;
      }
      m.set(a.wallet, s);
    }
    const seats = (m: Map<string, Stake>): Seat[] =>
      [...m]
        .map(([wallet, s]) => ({ wallet, usdc: s.orders + s.cost }))
        .filter((s) => s.usdc >= 0.01)
        .sort((a, b) => b.usdc - a.usdc);
    return { back: seats(by.back), fade: seats(by.fade) };
  }, [activity]);

  if (!activity) return null;
  const open = take.phase === "challenge" || take.phase === "live";
  const empty = !sides.back.length && !sides.fade.length;

  return (
    <section>
      <h2 className="label mb-3 flex items-center">
        The room
        <Info>Everyone with money in this market, split by side and biggest first. Backers think the creator is right, faders think they are wrong.</Info>
      </h2>
      {empty ? (
        <p className="text-sm text-paper-2">Nobody is in yet. The first order sets the opening odds.</p>
      ) : (
        <div className="grid grid-cols-1 gap-x-10 gap-y-6 sm:grid-cols-2">
          {(["back", "fade"] as const).map((side) => {
            const seats = sides[side];
            const total = seats.reduce((n, s) => n + s.usdc, 0);
            const tone = side === "back" ? "text-back" : "text-fade";
            return (
              <div key={side}>
                <div className="flex items-baseline justify-between border-b border-rule pb-2">
                  <p className="text-sm">
                    <span className={`font-medium ${tone}`}>{side === "back" ? "Backing" : "Fading"}</span>{" "}
                    <span className="text-paper-3">@{take.handle}</span>
                  </p>
                  <p className="num text-xs text-paper-3">
                    {seats.length} {seats.length === 1 ? "trader" : "traders"} · {Math.round(total).toLocaleString("en-US")} mUSDC
                  </p>
                </div>
                {/* Overlapping faces: how full this side is, at a glance. */}
                {seats.length > 0 && (
                  <div className="mt-3 flex -space-x-2">
                    {seats.slice(0, 8).map((s) => (
                      <span key={s.wallet} className="rounded-full ring-2 ring-ink">
                        <TraderAvatar wallet={s.wallet} size={26} />
                      </span>
                    ))}
                    {seats.length > 8 && <span className="num grid h-[26px] place-items-center pl-3 text-xs text-paper-3">+{seats.length - 8}</span>}
                  </div>
                )}
                <ul className="mt-2">
                  {seats.length === 0 && <li className="py-2 text-sm text-paper-3">Nobody yet.</li>}
                  {seats.slice(0, SHOWN).map((s) => (
                    <li key={s.wallet} className="flex items-center gap-2 py-1.5 text-sm">
                      <TraderLink wallet={s.wallet} className="min-w-0 flex-1 truncate text-paper-2 hover:text-paper">
                        <TraderLabel wallet={s.wallet} me={me} avatar={false} />
                      </TraderLink>
                      <span className="num text-paper">{s.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
                      {open && s.wallet !== me ? (
                        <Link href={tailHref(take.id, side, s.usdc, s.wallet)} scroll={false} className={`label w-8 text-right hover:text-paper ${tone}`}>
                          Tail
                        </Link>
                      ) : (
                        <span className="w-8" />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
