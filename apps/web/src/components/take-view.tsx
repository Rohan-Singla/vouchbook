"use client";
import { isAddress } from "@/lib/address";
import { idOfSlug, marketPath } from "@/lib/market-path";
import { claimText, sourceText } from "@/lib/market-text";
import { CREATOR_CLAIM_DAYS, CREATOR_FEE_BPS, KIND_LABEL, creatorFeeOf, usesPool, yesRule } from "@backtake/shared";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { bytesToHex } from "@noble/hashes/utils";
import { termsHashHex, type Terms } from "@backtake/shared";
import { explorer } from "@/lib/chain";
import { useActivity } from "@/lib/activity";
import { useModeration } from "@/lib/use-moderation";
import { countdown, fullTime, musdc, pct, shortAddr, shortTime, usd, usdNum, utc } from "@/lib/format";
import { usePool } from "@/lib/pool";
import { backOdds, questionOf, takingBets, type Take } from "@/lib/takes";
import { useNow, useTakes } from "@/lib/use-takes";
import { AssetBadge } from "./asset-badge";
import { nextClock, PHASE_TONE, PhaseLine } from "./phase";
import { MarketCharts, OddsBreakdown } from "./market-odds";
import { MarketTabs } from "./market-tabs";
import { MarketCard } from "./market-card";
import { BookmarkButton } from "./prefs-ui";
import { ShareLink } from "./share-link";
import { ResolutionCard } from "./resolution-card";
import { RulesSummary } from "./rules-summary";
import { NewsGrid, useNews } from "./news-list";
import { XPostCard } from "./x-post";
import { blinkUrl, marketText } from "@/lib/share";
import { Receipt } from "./receipt";
import { CreatorPanel } from "./creator-chip";
import { Slip } from "./slip";
import { TheRoom } from "./the-room";
import { Attribution } from "./take-row";



export function TakeView({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ side?: string; amt?: string; tail?: string }> }) {
  const id = idOfSlug(use(params).slug);
  const q = use(searchParams);
  const initial = q.side === "fade" ? "fade" : "back";
  // ?amt and ?tail come from a "Tail" link: the slip opens on that bet's side and size.
  const amt = Number(q.amt);
  const tail = { amount: Number.isFinite(amt) && amt >= 1 ? String(Math.round(amt)) : undefined, wallet: isAddress(q.tail) ? q.tail : undefined };
  const { takes, error, refresh } = useTakes();
  const take = takes?.find((t) => t.id === id);

  if (error && !takes) return <p className="num py-16 text-sm text-fade">Could not reach devnet: {error}</p>;
  if (!takes) return <p className="label py-16">Loading market…</p>;
  if (!take) return <p className="py-16 text-paper-2">No market {Number.isNaN(id) ? "here" : `#${id}`}. <Link href="/markets" className="underline">All markets</Link></p>;

  return <TakeBody take={take} takes={takes} refresh={refresh} initial={initial} tail={tail} />;
}

function TakeBody({
  take,
  takes,
  refresh,
  initial,
  tail,
}: {
  take: Take;
  takes: Take[];
  refresh: () => void;
  initial: "back" | "fade";
  tail: { amount?: string; wallet?: string };
}) {
  const { rows: activity } = useActivity(take);
  // A link with only the id, or older words, shows the market's current URL without a reload.
  const path = marketPath(take);
  useEffect(() => {
    if (window.location.pathname !== path) window.history.replaceState(null, "", path + window.location.search + window.location.hash);
  }, [path]);
  const moderation = useModeration();
  const hidden = moderation.hidden.find((h) => h.takeId === take.id);
  const odds = backOdds(take);
  const clock = nextClock(take);
  return (
    <div className="py-8">
      <nav className="label flex items-center gap-2">
        <Link href="/markets" className="hover:text-paper-2">Markets</Link>
        <span>/</span>
        <span className="text-paper-2">{take.asset}</span>
        <span>/</span>
        <span>#{take.id}</span>
      </nav>

      <header className="mt-5 flex items-start gap-4">
        <AssetBadge take={take} size={56} />
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight md:text-[32px]">
            {questionOf(take, usd, shortTime)}
            <BookmarkButton id={take.id} className="ml-2 inline-grid size-8 align-middle" />
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Attribution take={take} />
            <ShareLink text={marketText(take)} path={marketPath(take)} label="Share" className="label hover:text-paper" />
            {takingBets(take) && !hidden && !moderation.cancelling.includes(take.id) && (
              <a
                href={blinkUrl(take.id)}
                target="_blank"
                rel="noreferrer"
                title="This market as a Solana blink: Back and Fade buttons that work in any blink-aware wallet or app"
                className="label hover:text-paper"
              >
                Blink ↗
              </a>
            )}
          </div>
        </div>
      </header>

      {(take.phase === "cancelled" || moderation.cancelling.includes(take.id)) && (
        <p className="mt-5 rounded-[6px] border border-gold/50 bg-gold/10 px-4 py-3 text-sm text-paper-2">
          <span className="text-gold">{take.phase === "cancelled" ? "Cancelled." : "Being cancelled."}</span> Vouchbook pulled this market during its
          pre-market. Every pre-market order is refunded in full once the pre-market ends ({shortTime(take.commitEndTs)}); the built-in wallet
          collects it on its own.
        </p>
      )}
      {hidden && take.phase !== "cancelled" && (
        <p className="mt-5 rounded-[6px] border border-rule bg-ink-2 px-4 py-3 text-sm text-paper-2">
          <span className="text-paper">Removed from listings:</span> {hidden.reason}. The market itself is on chain and still resolves by its rules.
        </p>
      )}

      <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule sm:grid-cols-4">
        <Stat
          k="Chance creator is right"
          tone={take.resolution ? (take.resolution.outcome === take.creatorSide ? "text-back" : "text-fade") : odds === null ? "text-paper" : odds >= 0.5 ? "text-back" : "text-fade"}
          v={take.resolution ? (take.resolution.outcome === take.creatorSide ? "Called it" : "Missed") : odds === null ? "no trades yet" : pct(odds)} />
        <Stat k="Volume" v={musdc(take.backTotal + take.fadeTotal)} />
        <Stat k="Pre-market traders" v={String(take.vault.commitCount)} />
        <Stat k={clock ? clock.what : "status"} tone={PHASE_TONE[take.phase]} v={clock ? <Countdown ts={clock.ts} /> : <PhaseLine take={take} />} />
      </dl>
      {take.status === "open" && <RulesSummary take={take} />}

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="min-w-0 space-y-8 lg:col-span-8">
          {take.resolution && <Receipt take={take} />}

          <section>
            <h2 className="label mb-3">The call this market is on</h2>
            <XPostCard url={take.postUrl} fallback={{ handle: take.handle, text: take.quote || `${claimText(take)}.` }} />
          </section>

          <TheRoom take={take} activity={activity} />

          <MarketCharts take={take} activity={activity} />
          <OddsBreakdown take={take} />


          <Timeline take={take} />
          <Rules take={take} />
          <MarketTabs take={take} activity={activity} onDone={refresh} />
          <MarketNews take={take} />

          <details className="group border-t border-rule pt-4">
            <summary className="label flex cursor-pointer list-none items-center justify-between hover:text-paper-2">
              <span>Contract details and on-chain records</span>
              <span className="transition-transform group-open:rotate-45">+</span>
            </summary>
            <ContractTable take={take} />
          </details>
        </div>

        <aside className="min-w-0 lg:col-span-4">
          <div className="lg:sticky lg:top-6">
            {/* Keyed so a new Tail link on this same page reopens the slip on that bet. */}
            <Slip
              key={`${initial}-${tail.amount}-${tail.wallet}`}
              take={take}
              onDone={refresh}
              initialAction={initial}
              initialAmount={tail.amount}
              tailOf={tail.wallet}
            />
            <div className="mt-4">
              <ResolutionCard take={take} />
            </div>
            <div className="mt-4">
              <CreatorPanel take={take} takes={takes} />
            </div>
          </div>
        </aside>
      </div>

      <Related take={take} takes={takes} />
    </div>
  );
}

function Stat({ k, v, tone = "text-paper" }: { k: string; v: React.ReactNode; tone?: string }) {
  return (
    <div className="bg-ink-2 px-4 py-3">
      <dt className="label">{k}</dt>
      <dd className={`num mt-1 text-[15px] ${tone}`}>{v}</dd>
    </div>
  );
}

function Countdown({ ts }: { ts: number }) {
  const now = useNow();
  return <>{countdown(ts - now)}</>;
}

/** The four clocks of a take, with the current stage highlighted. */
function Timeline({ take }: { take: Take }) {
  const steps = [
    { label: "Pre-market", sub: "back or fade; early orders set the opening odds", until: take.commitEndTs },
    { label: "Live", sub: "buy or sell Yes and No shares", until: take.tradingEndTs },
    { label: "Resolving", sub:
        take.kind === "fear-greed"
          ? "waiting for the day's index value"
          : take.kind === "outperform"
            ? "waiting for the final prices"
            : take.kind === "hit-high" || take.kind === "hit-low" || take.kind === "long" || take.kind === "short"
              ? "checking every candle"
              : `${Math.round(take.windowSecs / 60)}-minute average price`, until: take.deadlineTs },
    { label: "Resolved", sub: "winners claim", until: Infinity },
  ];
  const STAGE: Record<Take["phase"], number> = {
    challenge: 0,
    launching: 1,
    live: 1,
    observing: 2,
    resolving: 2,
    resolved: 3,
    refunded: 3,
    void: 3,
    cancelled: 3,
  };
  const current = STAGE[take.phase];
  return (
    <section>
      <h2 className="label border-b border-rule pb-3">Timeline</h2>
      <ol className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.label} className="min-w-0">
            <div className={`h-1 rounded-full ${i < current ? "bg-paper-3" : i === current ? "bg-back" : "bg-ink-3"}`} />
            <p className={`mt-3 text-sm ${i === current ? "text-paper" : "text-paper-2"}`}>{s.label}</p>
            <p className="mt-0.5 text-xs text-paper-3">{s.sub}</p>
            {Number.isFinite(s.until) && <p className="num mt-1 text-xs text-paper-3">ends {shortTime(s.until)}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The contract in plain sentences. The exact terms are in the details table and the hash. */
function Rules({ take }: { take: Take }) {
  const pool = usePool(take.network, usesPool(take.kind) ? take.pool : "");
  const yes = take.creatorSide === "yes";
  return (
    <section id="rules" className="scroll-mt-6">
      <h2 className="label border-b border-rule pb-3">Rules</h2>
      <ul className="mt-4 space-y-3 text-[15px] leading-relaxed text-paper-2">
        <li>
          Resolves <span className="text-paper">Yes</span> if {yesRule(take, usd, shortTime).replace(/^Yes if /, "")} Otherwise <span className="text-paper">No</span>.
        </li>
        <li>{sourceText(take, pool?.name, pool?.dex)}</li>
        {(take.kind === "hit-high" || take.kind === "hit-low") && (
          <li>Once the price is hit the answer is known, but the market still runs to its close and resolves after the deadline.</li>
        )}
        {(take.kind === "long" || take.kind === "short") && (
          <li>
            If the stop trades first, or neither level trades by the deadline, it resolves No. If one candle crosses both, their order is unknown and the market is
            refunded. Once a level is hit the answer is known, but the market still runs to its close. It follows this pool on CoinGecko, not the
            trader&apos;s exchange.
          </li>
        )}
        <li>
          <span className="text-back">Back</span> means you agree with @{take.handle} ({yes ? "Yes" : "No"}).{" "}
          <span className="text-fade">Fade</span> means you don&apos;t ({yes ? "No" : "Yes"}).
        </li>
        <li>If the pre-market misses the market&apos;s minimum to go live, one side has no orders, or the odds would open below 1% or above 99%, every pre-market order is refunded.</li>
        <li>If no usable price exists at the deadline, the market is voided and pre-market orders are refunded pro-rata.</li>
        <li>
          <CreatorFee take={take} />
        </li>
      </ul>
    </section>
  );
}

export function termsOf(t: Take): Terms {
  return {
    version: 1,
    asset: t.assetRaw,
    network: t.network,
    pool: t.pool,
    comparator: t.comparator,
    threshold: t.threshold,
    ...(t.upper ? { upper: t.upper } : {}),
    ...(t.stop ? { stop: t.stop } : {}),
    observationWindowSecs: t.windowSecs,
    priceSource: t.priceSource,
    commitEndTs: t.commitEndTs,
    deadlineTs: t.deadlineTs,
  };
}

function ContractTable({ take }: { take: Take }) {
  const pool = usePool(take.network, usesPool(take.kind) ? take.pool : "");

  const onChainHash = bytesToHex(take.termsHash);
  const hashOk = onChainHash === termsHashHex(termsOf(take));
  const mins = Math.round(take.windowSecs / 60);

  const rows: [string, React.ReactNode][] = [
    ["Creator's side", `${take.creatorSide === "yes" ? "Yes" : "No"}: ${claimText(take)}`],
    ["Market type", KIND_LABEL[take.kind]],
    ...(take.stop ? ([["Take profit · stop", `${usd(take.threshold)} · ${usd(take.stop)}`]] as [string, React.ReactNode][]) : []),
    ...(usesPool(take.kind)
      ? ([
          [
            "Settles on",
            take.kind === "long" || take.kind === "short"
              ? "The first one-minute candle from the end of the pre-market to the deadline that trades past the take profit or the stop"
              : take.kind === "hit-high" || take.kind === "hit-low"
              ? "The highest high (or lowest low) of every one-minute candle from the end of the pre-market to the deadline"
              : `Mean of the ${mins} one-minute closes ending at the deadline`,
          ],
          [
            "Price source",
            <span key="p">
              CoinGecko on-chain OHLCV ·{" "}
              <a href={`https://www.geckoterminal.com/${take.network}/pools/${take.pool}`} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2 hover:decoration-paper-3">
                {pool?.name ?? shortAddr(take.pool)}
              </a>
              {pool?.dex ? ` on ${pool.dex}` : ""}
            </span>,
          ],
          ["Pool liquidity", pool?.liquidityUsd ? `${usdNum(pool.liquidityUsd)} · 24h volume ${usdNum(pool.volume24hUsd ?? NaN)}` : "n/a"],
        ] as [string, React.ReactNode][])
      : ([
          [
            "Settles on",
            take.kind === "fear-greed"
              ? "The index value CoinGecko publishes for the day ending at the deadline"
              : "Each coin's price change from the end of the pre-market to the deadline",
          ],
          ["Data source", sourceText(take)],
        ] as [string, React.ReactNode][])),
    ["Pre-market ends", `${fullTime(take.commitEndTs)} · ${utc(take.commitEndTs)}`],
    ["Trading closes", `${fullTime(take.tradingEndTs)} · ${utc(take.tradingEndTs)} (when the resolution window opens)`],
    ["Deadline", `${fullTime(take.deadlineTs)} · ${utc(take.deadlineTs)}`],
    ["No usable price", "Voided. After the grace period every pre-market order is refunded pro-rata. Shares bought on the live market are not."],
    [
      "Resolver",
      <span key="r">
        Vouchbook resolver key{" "}
        <a href={explorer("address", take.vault.resolver)} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2">
          {shortAddr(take.vault.resolver.toBase58())}
        </a>
        . A trusted signer: it records the price and evidence on-chain, and the registry derives the outcome from them.
      </span>,
    ],
    [
      "Terms hash",
      <span key="h" title={onChainHash}>
        {onChainHash.slice(0, 16)}… <span className={hashOk ? "text-back" : "text-fade"}>{hashOk ? "matches these terms" : "does not match"}</span>
      </span>,
    ],
    [
      "On-chain",
      <span key="o" className="space-x-3">
        <a href={explorer("address", take.pda)} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2">take</a>
        <a href={explorer("address", take.betVault)} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2">bet vault</a>
        {take.vault.launched && (
          <a href={explorer("address", take.vault.market)} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2">market</a>
        )}
      </span>,
    ],
  ];

  return (
    <dl className="mt-4 divide-y divide-rule border-y border-rule">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-1 py-3 text-sm sm:grid-cols-[160px_1fr] sm:gap-6">
          <dt className="label pt-0.5">{k}</dt>
          <dd className="num min-w-0 break-words text-[13px] text-paper-2">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const OPEN: Take["phase"][] = ["challenge", "launching", "live", "observing", "resolving"];

/** Other markets on the same token or from the same creator: open ones first, nearest deadline first. */
function Related({ take, takes }: { take: Take; takes: Take[] }) {
  const score = (t: Take) => (t.asset === take.asset ? 2 : 0) + (t.handle.toLowerCase() === take.handle.toLowerCase() ? 1 : 0);
  const { hidden } = useModeration();
  const rows = takes
    .filter((t) => t.id !== take.id && score(t) > 0 && !hidden.some((h) => h.takeId === t.id))
    .sort(
      (a, b) =>
        Number(OPEN.includes(b.phase)) - Number(OPEN.includes(a.phase)) ||
        score(b) - score(a) ||
        Math.abs(a.deadlineTs - take.deadlineTs) - Math.abs(b.deadlineTs - take.deadlineTs),
    )
    .slice(0, 3);
  if (!rows.length) return null;
  return (
    <section className="mt-12">
      <h2 className="label border-b border-rule pb-3">Related markets · more on {take.asset} and from @{take.handle}</h2>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((t) => (
          <MarketCard key={t.id} take={t} takes={takes} />
        ))}
      </div>
    </section>
  );
}

/** Wrapped and bridged coins have no news of their own; their headlines are the real coin's. */
const NEWS_COIN: Record<string, string> = {
  "wrapped-solana": "solana",
  "coinbase-wrapped-btc": "bitcoin",
  "wrapped-btc-wormhole": "bitcoin",
  "wrapped-bitcoin": "bitcoin",
  "ethereum-wormhole": "ethereum",
};

function MarketNews({ take }: { take: Take }) {
  const pooled = usesPool(take.kind);
  const pool = usePool(take.network, pooled ? take.pool : "");
  const [more, setMore] = useState(false);
  // undefined holds the fetch until the pool loads; "" is all crypto news.
  const coinId = pool?.coinId ? (NEWS_COIN[pool.coinId] ?? pool.coinId) : undefined;
  const coin = take.kind === "outperform" ? take.pool : take.kind === "fear-greed" ? "" : coinId;
  const { rows, error } = useNews(coin);
  if (pooled && (!pool || !pool.coinId)) return null;
  const title = take.kind === "fear-greed" ? "Crypto news" : `${take.asset} news`;
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <span className="text-xs text-paper-3">CoinGecko · last 3 days</span>
      </div>
      <NewsGrid rows={rows} error={error} limit={more ? 21 : 7} />
      {rows && rows.length > 7 && (
        <button onClick={() => setMore(!more)} className="mt-2 w-full rounded-[8px] border border-rule py-2 text-sm text-paper-2 hover:border-paper-3 hover:text-paper">
          {more ? "Show fewer" : `Show ${Math.min(21, rows.length) - 7} more`}
        </button>
      )}
    </section>
  );
}

/**
 * The planned creator fee for this market: 0.4% of live trading volume, claimable by the post's
 * author with X only if the call is right, otherwise to pre-market winners. Devnet shows it;
 * mainnet will pay it.
 */
function CreatorFee({ take }: { take: Take }) {
  const fee = creatorFeeOf(take.tradedUsdc);
  const amount = fee > 0 ? `${fee.toFixed(2)} mUSDC` : "nothing yet";
  const right = take.resolution ? take.resolution.outcome === take.creatorSide : null;
  return (
    <>
      Creator fee: {CREATOR_FEE_BPS / 100}% of live trading goes to @{take.handle}, but only if the call is right. They claim it by signing
      in with X, even if someone else listed the market; if the call is wrong or it goes unclaimed for {CREATOR_CLAIM_DAYS} days, it goes to
      pre-market winners.{" "}
      <span className="text-paper">
        {right === null ? `So far: ${amount}.` : right ? `Earned: ${amount}.` : `Missed call: ${amount} went to pre-market winners.`}
      </span>{" "}
      <span className="text-paper-3">Planned for mainnet; on devnet it is shown, not paid.</span>
    </>
  );
}
