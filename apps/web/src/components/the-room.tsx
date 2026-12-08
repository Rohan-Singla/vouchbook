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
 * Who is on each side, by what they put in (pre-market orders and live buys), biggest first. The
 * point of a market on someone's call is the crowd around it: this puts the crowd next to the call.
 */
export function TheRoom({ take, activity }: { take: Take; activity: Activity[] | null }) {
  const me = useWallet().publicKey?.toBase58() ?? null;
  const sides = useMemo(() => {
    const by = { back: new Map<string, number>(), fade: new Map<string, number>() };
    for (const a of activity ?? []) {
      if (!a.wallet || !a.action || (a.kind !== "order" && a.kind !== "buy")) continue;
      const m = by[a.action];
      m.set(a.wallet, (m.get(a.wallet) ?? 0) + a.usdc);
    }
    const seats = (m: Map<string, number>): Seat[] => [...m].map(([wallet, usdc]) => ({ wallet, usdc })).sort((a, b) => b.usdc - a.usdc);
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
