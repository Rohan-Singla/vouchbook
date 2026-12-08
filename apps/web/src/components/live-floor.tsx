"use client";
import { marketPath } from "@/lib/market-path";
import { useWallet } from "@/lib/wallet";
import { useModeration } from "@/lib/use-moderation";
import { Info } from "@/components/info";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useMemo } from "react";
import { TELEGRAM_URL } from "@backtake/shared";
import { useFeed, verbOf } from "@/lib/feed";
import { ago, cleanQuote, countdown, signed } from "@/lib/format";
import { useLeaderboard } from "@/lib/leaderboard";
import { tailHref, tailable } from "@/lib/tail";
import { isFast, type Take } from "@/lib/takes";
import { useNow, useTakes } from "@/lib/use-takes";
import { SPRING } from "./motion";
import { TraderAvatar, TraderLabel, TraderLink } from "./trader-label";

const ROWS = 8;

/**
 * The homepage's living middle: every trade as it lands, with a Tail button, beside the traders
 * making money and the markets ending today. People first, the protocol second.
 */
export function LiveFloor() {
  const feed = useFeed();
  const me = useWallet().publicKey?.toBase58() ?? null;
  const { takes } = useTakes();
  const now = useNow();
  const byId = useMemo(() => new Map((takes ?? []).map((t) => [t.id, t])), [takes]);

  return (
    <section className="grid grid-cols-1 gap-x-12 gap-y-14 border-t border-rule py-16 lg:grid-cols-12">
      <div className="lg:col-span-7">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="flex items-center text-2xl font-semibold tracking-tight">
            On the floor
            <Info>
              Every order and buy across Vouchbook, about a second after it confirms on Solana. <b className="text-paper">Tail</b> copies a bet: it opens the market
              with the same side and amount, and nothing is placed until you press the button.
            </Info>
          </h2>
          <span className="label flex items-center gap-1.5">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full rounded-full bg-back opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex size-1.5 rounded-full bg-back" />
            </span>
            every trade, as it lands
          </span>
        </div>
        {!feed ? (
          <p className="label mt-6">Reading trades…</p>
        ) : feed.length === 0 ? (
          <p className="mt-6 text-sm text-paper-2">Quiet so far. The first trade of the day shows up here a second after it confirms.</p>
        ) : (
          <ol className="mt-5">
            <AnimatePresence initial={false}>
              {feed.slice(0, ROWS).map((t) => {
                const take = byId.get(t.takeId);
                const open = take && (take.phase === "challenge" || take.phase === "live");
                return (
                  <motion.li
                    key={t.id}
                    layout
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={SPRING.settle}
                    className="flex items-center gap-3 border-b border-rule py-3"
                  >
                    <TraderLink wallet={t.wallet}>
                      <TraderAvatar wallet={t.wallet} size={32} />
                    </TraderLink>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-paper-2">
                        <TraderLink wallet={t.wallet} className="font-medium text-paper hover:underline">
                          <TraderLabel wallet={t.wallet} avatar={false} />
                        </TraderLink>{" "}
                        <span className={t.action === "fade" ? "text-fade" : "text-back"}>{verbOf(t)}</span>{" "}
                        <Link href={marketPath(t.takeId)} className="hover:text-paper">
                          @{t.handle} on {take?.asset ?? t.asset}
                        </Link>
                      </p>
                      {take?.quote && cleanQuote(take.quote) && (
                        <p className="mt-0.5 truncate font-serif text-[15px] italic text-paper-3">&ldquo;{cleanQuote(take.quote)}&rdquo;</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="num text-sm text-paper">{t.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</p>
                      <p className="num text-[11px] text-paper-3">{ago(t.ts, now)}</p>
                    </div>
                    {open && tailable(t.kind, t.action, t.wallet, me) ? (
                      <Link
                        href={tailHref(t.takeId, t.action, t.usdc, t.wallet)}
                        className={`press shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${
                          t.action === "fade" ? "border-fade/50 text-fade hover:bg-fade hover:text-on-accent" : "border-back/50 text-back hover:bg-back hover:text-on-accent"
                        }`}
                      >
                        Tail
                      </Link>
                    ) : (
                      <span className="w-[46px] shrink-0" />
                    )}
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ol>
        )}
      </div>

      <aside className="space-y-12 lg:col-span-5">
        <SharpTraders />
        <EndingToday takes={takes} now={now} />
        <div className="border-l-2 border-back pl-4">
          <p className="text-[15px] font-medium">The floor talks on Telegram</p>
          <p className="mt-1 text-sm text-paper-2">Calls worth listing, bad takes worth fading, and first word on new markets.</p>
          <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-paper underline underline-offset-4 hover:text-back">
            Join the group ↗
          </a>
        </div>
      </aside>
    </section>
  );
}

/** Top five traders by P&L on finished markets, each a link to their page where they can be followed. */
function SharpTraders() {
  const { data } = useLeaderboard();
  const top = data?.traders.slice(0, 5) ?? null;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h3 className="label flex items-center">
          Sharpest traders
          <Info>Ranked by P&amp;L on finished markets: what they got back, paid out or still claimable, minus what they put in.</Info>
        </h3>
        <Link href="/leaderboard" className="text-xs text-paper-3 hover:text-paper">
          Leaderboard →
        </Link>
      </div>
      {!top ? (
        <p className="label mt-4">…</p>
      ) : top.length === 0 ? (
        <p className="mt-4 text-sm text-paper-2">Nobody has finished a market yet.</p>
      ) : (
        <ol className="mt-3">
          {top.map((r, i) => (
            <li key={r.wallet}>
              <TraderLink wallet={r.wallet} className="group flex items-center gap-3 py-2">
                <span className="num w-4 text-xs text-paper-3">{i + 1}</span>
                <TraderAvatar wallet={r.wallet} size={24} />
                <span className="min-w-0 flex-1 truncate text-sm text-paper group-hover:underline">
                  <TraderLabel wallet={r.wallet} avatar={false} />
                </span>
                <span className="num text-xs text-paper-3">
                  {r.won}/{r.markets} won
                </span>
                <span className={`num w-16 text-right text-sm ${r.pnl >= 0 ? "text-up" : "text-down"}`}>{signed(r.pnl)}</span>
              </TraderLink>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Open markets that resolve within a day, soonest first: the reason to come back tonight. */
function EndingToday({ takes, now }: { takes: Take[] | null; now: number }) {
  const { hidden } = useModeration();
  const hiddenIds = new Set(hidden.map((h) => h.takeId));
  const soon = (takes ?? [])
    .filter((t) => !hiddenIds.has(t.id))
    .filter((t) => (t.phase === "challenge" || t.phase === "live") && (isFast(t) || t.deadlineTs - now < 86400))
    .sort((a, b) => a.deadlineTs - b.deadlineTs)
    .slice(0, 4);
  return (
    <div>
      <h3 className="label flex items-center">
        Settles within a day
        <Info>Fast markets resolve within a day of listing, often in a few hours, with a 10 minute pre-market.</Info>
      </h3>
      {soon.length === 0 ? (
        <p className="mt-3 text-sm text-paper-2">
          Nothing settles today. Fast markets run for hours, not weeks:{" "}
          <Link href="/create" className="text-paper underline underline-offset-4">
            list one
          </Link>
          .
        </p>
      ) : (
        <ul className="mt-3">
          {soon.map((t) => (
            <li key={t.id}>
              <Link href={marketPath(t)} className="group flex items-baseline gap-3 py-2">
                <span className="num w-20 shrink-0 text-sm text-gold">{countdown(t.deadlineTs - now)}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-paper-2 group-hover:text-paper">
                  @{t.handle} · {t.asset}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
