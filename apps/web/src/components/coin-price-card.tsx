"use client";
import type { Major } from "@backtake/shared";
import { SparkSvg } from "./sparkline-svg";
import { CgLink } from "./cg-credit";

const big = (n: number) => (n >= 1e12 ? `$${(n / 1e12).toFixed(2)}T` : `$${(n / 1e9).toFixed(1)}B`);

/** A coin's live price in the grid, the way prediction sites pin BTC among its markets. */
export function CoinPriceCard({ coin }: { coin: Major }) {
  const up = (coin.change24h ?? 0) >= 0;
  return (
    <article className="flex flex-col overflow-hidden rounded-[12px] border border-rule bg-ink-2">
      <div className="flex items-center gap-3 p-4 pb-0">
        {coin.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coin.image} alt="" width={40} height={40} className="rounded-[8px]" />
        )}
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-tight text-paper">{coin.symbol}</p>
          <p className="text-sm text-paper-3">{coin.name}</p>
        </div>
        <span className="label ml-auto">7 days · <CgLink /></span>
      </div>
      <div className="mt-2 flex-1">
        <SparkSvg values={coin.spark} color={up ? "var(--color-up)" : "var(--color-down)"} height={86} />
      </div>
      <div className="flex items-baseline justify-between gap-3 px-4 pb-4 pt-2">
        <p className="num text-2xl leading-none text-paper">
          ${coin.priceUsd.toLocaleString("en-US", { maximumFractionDigits: coin.priceUsd >= 1000 ? 0 : 2 })}
          <span className={`ml-2 text-sm ${up ? "text-up" : "text-down"}`}>
            {coin.change24h === null ? "" : `${up ? "+" : ""}${coin.change24h.toFixed(2)}%`}
          </span>
        </p>
        <p className="num text-xs text-paper-3">{big(coin.marketCap)} cap</p>
      </div>
    </article>
  );
}
