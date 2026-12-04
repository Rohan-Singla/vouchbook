"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { bytesToHex } from "@noble/hashes/utils";
import { termsHashHex, termsQuestion, type Terms } from "@backtake/shared";
import { explorer } from "@/lib/chain";
import { musdc, shortAddr, usd, usdNum, utc } from "@/lib/format";
import { fetchChallengers } from "@/lib/position";
import type { Take } from "@/lib/takes";
import { useTakes } from "@/lib/use-takes";
import { PhaseLine } from "./phase";
import { PriceChart } from "./price-chart";
import { Receipt } from "./receipt";
import { Slip } from "./slip";
import { Attribution } from "./take-row";

export function TakeView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { takes, error, refresh } = useTakes();
  const take = takes?.find((t) => t.id === Number(id));

  if (error && !takes) return <p className="num py-16 text-sm text-fade">Could not reach devnet: {error}</p>;
  if (!takes) return <p className="label py-16">Loading take…</p>;
  if (!take) return <p className="py-16 text-paper-2">No take #{id}. <Link href="/" className="underline">All takes</Link></p>;

  return (
    // Mobile order: quote, slip, details. Desktop: quote and details left, slip sticky right.
    <div className="grid grid-cols-1 gap-12 py-12 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-0">
      <div className="min-w-0 lg:col-span-7">
        <Attribution take={take} />
        <blockquote className="mt-4 font-serif text-[40px] italic leading-[1.05] md:text-[56px]">
          “{take.quote || `${take.asset} above ${usd(take.threshold)}.`}”
        </blockquote>
        <a href={take.postUrl} target="_blank" rel="noreferrer" className="label mt-4 inline-block hover:text-paper-2">
          View the post on X ↗
        </a>

        {take.resolution && (
          <div className="mt-10">
            <Receipt take={take} />
          </div>
        )}
      </div>

      <aside className="min-w-0 lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1">
        <div className="lg:sticky lg:top-8">
          <PhaseLine take={take} />
          <div className="mt-3">
            <Slip take={take} onDone={refresh} />
          </div>
        </div>
      </aside>

      <div className="min-w-0 lg:col-span-7">

        <section className="lg:mt-12">
          <h2 className="label border-b border-rule pb-3">The contract</h2>
          <p className="mt-5 text-xl leading-snug break-words">{termsQuestion(termsOf(take))}</p>
          <ContractTable take={take} />
        </section>

        <section className="mt-12">
          <h2 className="label border-b border-rule pb-3">{take.asset} price · settlement pool</h2>
          <div className="mt-5">
            <PriceChart take={take} />
          </div>
        </section>

        <Challengers take={take} />
      </div>
    </div>
  );
}

export function termsOf(t: Take): Terms {
  return {
    version: 1,
    asset: t.asset,
    network: t.network,
    pool: t.pool,
    comparator: "above",
    threshold: t.threshold,
    observationWindowSecs: t.windowSecs,
    priceSource: "coingecko-onchain-ohlcv",
    commitEndTs: t.commitEndTs,
    deadlineTs: t.deadlineTs,
  };
}

interface PoolInfo {
  name?: string;
  dex?: string;
  liquidityUsd?: number;
  volume24hUsd?: number;
}

function ContractTable({ take }: { take: Take }) {
  const [pool, setPool] = useState<PoolInfo | null>(null);
  useEffect(() => {
    fetch(`/api/pool?network=${take.network}&pool=${take.pool}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setPool)
      .catch(() => setPool(null));
  }, [take.network, take.pool]);

  const onChainHash = bytesToHex(take.termsHash);
  const hashOk = onChainHash === termsHashHex(termsOf(take));
  const mins = Math.round(take.windowSecs / 60);

  const rows: [string, React.ReactNode][] = [
    ["Creator's side", take.creatorSide === "yes" ? `YES: ends above ${usd(take.threshold)}` : `NO: does not end above ${usd(take.threshold)}`],
    ["Settles on", `Mean of the ${mins} one-minute closes ending at the deadline`],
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
    ["Challenge closes", utc(take.commitEndTs)],
    ["Trading closes", `${utc(take.tradingEndTs)} (when the settlement window opens)`],
    ["Deadline", utc(take.deadlineTs)],
    ["No usable price", "Not resolved. After the grace period every challenge stake is refunded. Shares bought on the live market are not."],
    [
      "Resolver",
      <span key="r">
        Back the Take resolver key{" "}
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
    <dl className="mt-6 divide-y divide-rule border-y border-rule">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-1 py-3 text-sm sm:grid-cols-[160px_1fr] sm:gap-6">
          <dt className="label pt-0.5">{k}</dt>
          <dd className="num min-w-0 break-words text-[13px] text-paper-2">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Challengers({ take }: { take: Take }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof fetchChallengers>> | null>(null);
  useEffect(() => {
    fetchChallengers(take).then(setRows).catch(() => setRows([]));
  }, [take.id, take.vault.commitCount]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows || rows.length === 0) return null;
  const creator = take.creatorWallet?.toBase58();
  return (
    <section className="mt-12">
      <h2 className="label flex justify-between border-b border-rule pb-3">
        <span>Who took a side</span>
        <span className="num">{rows.length}</span>
      </h2>
      <ul className="divide-y divide-rule">
        {rows.map((r) => (
          <li key={r.owner.toBase58()} className="num flex items-center justify-between py-2.5 text-[13px]">
            <a href={explorer("address", r.owner)} target="_blank" rel="noreferrer" className="text-paper-2 hover:text-paper">
              {shortAddr(r.owner.toBase58())}
              {r.owner.toBase58() === creator && <span className="label ml-2 text-back">creator</span>}
            </a>
            <span className="space-x-4">
              {r.back > 0 && <span className="text-back">back {musdc(r.back)}</span>}
              {r.fade > 0 && <span className="text-fade">fade {musdc(r.fade)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
