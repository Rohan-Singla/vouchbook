"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SPRING } from "@/components/motion";
import { useLive } from "@/lib/live";
import { ago } from "@/lib/format";
import { TraderLabel } from "./trader-label";
import { tailHref, tailable } from "@/lib/tail";

interface FeedItem {
  id: string;
  sig: string;
  ts: number;
  takeId: number;
  kind: "order" | "buy" | "sell";
  action: "back" | "fade" | null;
  usdc: number;
  wallet: string;
  handle: string;
  asset: string;
}

/** Seconds each trade spends crossing the strip, so a short feed does not race past. */
const SECS_PER_ITEM = 5;
/** Wait for a burst of updates to settle before refetching. */
const REFETCH_DELAY_MS = 800;

const verb = (t: FeedItem) => {
  const side = t.action === "fade" ? "Fade" : "Back";
  if (t.kind === "order") return t.action === "fade" ? "faded" : "backed";
  return t.kind === "buy" ? `bought ${side} on` : `sold ${side} on`;
};

function Trade({ t, now }: { t: FeedItem; now: number }) {
  const tone = t.action === "fade" ? "text-fade" : "text-back";
  return (
    <Link
      href={tailable(t.kind, t.action) ? tailHref(t.takeId, t.action, t.usdc, t.wallet) : `/take/${t.takeId}`}
      className="group flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-paper-2 hover:text-paper"
    >
      <span className="text-paper-3">
        <TraderLabel wallet={t.wallet} />
      </span>
      <span className={tone}>{verb(t)}</span>
      <span className="text-paper">@{t.handle}</span>
      <span className="num text-paper-3">
        · {t.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 })} mUSDC · {ago(t.ts, now)}
      </span>
      {tailable(t.kind, t.action) && <span className="label rounded-[2px] border border-rule px-1 text-paper-2 group-hover:border-paper-3 group-hover:text-paper">Tail</span>}
    </Link>
  );
}

/**
 * The live strip of trades across every market: on wider screens the newest one sits pinned on the
 * left and drops in when it lands, while the feed scrolls past beside it. Refetches whenever the projector announces a change, so
 * a trade shows up about a second after it confirms. Hover pauses the scroll; reduced motion turns
 * it into a plain scrollable row.
 */
export function TradeTicker({ className = "" }: { className?: string }) {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/feed", { cache: "no-store" });
      if (res.ok) setItems(((await res.json()) as { feed: FeedItem[] }).feed);
    } catch {
      // keep what is on screen; the next update retries
    }
  }, []);

  useEffect(() => {
    load();
    const tick = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => {
      clearInterval(tick);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  useLive("markets", () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, REFETCH_DELAY_MS);
  });

  if (!items || items.length === 0) return null;
  const latest = items[0];

  return (
    <div className={`flex items-center gap-4 overflow-hidden rounded-[3px] border border-rule bg-ink-2 px-3 py-2.5 ${className}`}>
      <span className="label flex shrink-0 items-center gap-1.5 text-paper-2">
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full rounded-full bg-back opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-back" />
        </span>
        Live
      </span>

      {/* On a phone there is no room for the pinned trade; the newest one leads the scroll instead. */}
      <div className="relative hidden shrink-0 overflow-hidden md:block">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={latest.id}
            initial={{ opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 14 }}
            transition={SPRING.settle}
          >
            <Trade t={latest} now={now} />
          </motion.div>
        </AnimatePresence>
      </div>

      {items.length > 1 && (
        <div className="ticker relative min-w-0 flex-1 overflow-hidden md:border-l md:border-rule md:pl-4 [mask-image:linear-gradient(to_right,transparent,black_4%,black_92%,transparent)]">
          {/* Two copies back to back: the track slides one copy's width, then loops seamlessly. */}
          <div className="ticker-track flex w-max" style={{ animationDuration: `${items.length * SECS_PER_ITEM}s` }}>
            {[0, 1].map((copy) => (
              <div key={copy} aria-hidden={copy === 1} className={`flex gap-8 pr-8 ${copy === 1 ? "motion-reduce:hidden" : ""}`}>
                {items.map((t) => (
                  <Trade key={`${copy}:${t.id}`} t={t} now={now} />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
