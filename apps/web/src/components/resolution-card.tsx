"use client";
import { Info } from "@/components/info";
import { usesPool, yesRule } from "@backtake/shared";
import { valueText } from "@/lib/market-text";
import { explorer } from "@/lib/chain";
import { shortAddr, shortTime, usd } from "@/lib/format";
import { usePool } from "@/lib/pool";
import type { Take } from "@/lib/takes";

/** Where the answer comes from and who writes it on chain, in one place. */
export function ResolutionCard({ take }: { take: Take }) {
  const pool = usePool(take.network, usesPool(take.kind) ? take.pool : "");
  const r = take.resolution;
  return (
    <section className="card p-4">
      <h2 className="label flex items-center">
        Resolution
        <Info>
          At the deadline CoinGecko data decides Yes or No. Price markets use the mean of the one-minute closes over a short window ending at the deadline,
          so one spike cannot flip the result. The price, the evidence link and a hash of the response are stored on chain.
        </Info>
      </h2>
      <dl className="mt-3 space-y-3 text-sm">
        <div>
          <dt className="label text-[10px]">Source</dt>
          <dd className="mt-0.5 text-paper-2">
            {usesPool(take.kind) ? (
              <>
                CoinGecko on-chain API, 1-minute candles for{" "}
                <a href={`https://www.geckoterminal.com/${take.network}/pools/${take.pool}`} target="_blank" rel="noreferrer" className="text-paper underline underline-offset-2">
                  {pool?.name ?? shortAddr(take.pool)}
                </a>
                {pool?.dex ? ` on ${pool.dex}` : ""}
              </>
            ) : take.kind === "fear-greed" ? (
              "CoinGecko API, Fear & Greed index (daily)"
            ) : (
              `CoinGecko API, aggregated prices of ${take.pool.split(",").join(" and ")}`
            )}
          </dd>
        </div>
        <div>
          <dt className="label text-[10px]">Rule</dt>
          <dd className="mt-0.5 text-paper-2">{yesRule(take, usd, shortTime)}</dd>
        </div>
        <div>
          <dt className="label text-[10px]">Oracle</dt>
          <dd className="mt-0.5 text-paper-2">
            The Vouchbook resolver{" "}
            <a href={explorer("address", take.vault.resolver)} target="_blank" rel="noreferrer" className="num text-paper underline underline-offset-2">
              {shortAddr(take.vault.resolver.toBase58())}
            </a>{" "}
            reads the data after the deadline and writes the price and a hash of CoinGecko&apos;s response on chain. The registry
            program, not the resolver, decides Yes or No from that price, and the pm-AMM market settles from the registry.
          </dd>
        </div>
        <div>
          <dt className="label text-[10px]">Status</dt>
          <dd className="mt-0.5">
            {r ? (
              <span className="text-paper-2">
                Resolved {r.outcome === "yes" ? "Yes" : "No"} at <span className="num text-paper">{valueText(take, r.observed)}</span> ·{" "}
                <a href={r.evidenceUri} target="_blank" rel="noreferrer" className="text-paper underline underline-offset-2">
                  evidence ↗
                </a>
              </span>
            ) : (
              <span className="text-paper-3">Not resolved yet. Trust model: a signing key, disclosed here; there is no on-chain price oracle in pm-AMM.</span>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}
