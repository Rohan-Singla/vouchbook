// Open a take: validate the terms, then create its order-book market and register the take, in one
// transaction.
// Used by the take:new CLI and by the keeper for approved submissions.
//
// Timeline:
//   now ── challenge ──> commitEnd ── live trading ──> tradingEnd = deadline - window ── observation ──> deadline

import { BN } from "@anchor-lang/core";
import { PublicKey, Transaction } from "@solana/web3.js";
import { pg } from "@backtake/db";
import { MIN_LIVE_SECS_AT_LAUNCH, exchangePdas, parsePrice, partsOf, sourceToChain, termsHash, termsQuestion, usesPool, type MarketKind, type Price, type Terms } from "@backtake/shared";
import { curator, registry } from "./env";
import { exchange } from "./exchange";
import { configPda, priceToChain, takePda } from "./registry";
import { poolInfo, publicEvidenceUrl } from "./price-source";

export interface OpenTakeInput {
  handle: string;
  post: string;
  quote: string;
  asset: string;
  network: string;
  pool: string;
  /** Market type; "above" when absent (every market before types existed). */
  kind?: MarketKind;
  /** Plain decimal threshold, e.g. "67.5": the line, the lower edge of a range, or the index level. */
  above: string;
  /** Upper edge of a "range" market. */
  upper?: string;
  deadlineTs: number;
  challengeSecs: number;
  windowSecs: number;
  side: "yes" | "no";
  creatorWallet?: string;
  minTotal: number;
  minLiquidity: number;
}

export interface OpenedTake {
  id: number;
  question: string;
  take: string;
  betVault: string;
  commitEndTs: number;
  tradingEndTs: number;
  deadlineTs: number;
  signature: string;
}

/**
 * Every check that does not need the chain, so a bad request fails before anything is created.
 * Returns the normalised handle and the parsed threshold.
 */
export function validateTake(i: OpenTakeInput, now = Math.floor(Date.now() / 1000)) {
  const kind = i.kind ?? "above";
  const int = (name: string, n: number) => {
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive whole number, got "${n}"`);
  };
  int("window-secs", i.windowSecs);
  int("challenge", i.challengeSecs);
  int("min-total", i.minTotal);
  int("min-liquidity", i.minLiquidity);
  if (!Number.isInteger(i.deadlineTs) || i.deadlineTs % 60 !== 0) throw new Error("deadline must land on a whole minute");
  if (i.windowSecs % 60 !== 0) throw new Error("the settlement window must be whole minutes (it averages 1-minute candles)");
  if (i.side !== "yes" && i.side !== "no") throw new Error(`side must be yes or no, got "${i.side}"`);
  if (!/^https:\/\/(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+/.test(i.post)) throw new Error("post must be an x.com status link");

  // Registry field limits (programs/take_registry: MAX_HANDLE, MAX_URL, MAX_QUOTE, MAX_SYMBOL, MAX_NETWORK, MAX_POOL).
  const handle = i.handle.replace(/^@/, "");
  const limits: [string, string, number][] = [
    ["handle", handle, 32],
    ["post", i.post, 200],
    ["quote", i.quote, 280],
    ["asset", i.asset, 16],
    ["network", i.network, 16],
    ["pool", i.pool, 64],
  ];
  for (const [name, value, max] of limits) {
    if (Buffer.byteLength(value) > max) throw new Error(`${name} is ${Buffer.byteLength(value)} bytes; the registry allows ${max}`);
  }
  if (usesPool(kind)) {
    // Hit markets record a 1000-candle page as evidence, whose limit has more digits.
    let evidenceUrl = publicEvidenceUrl(i.network, i.pool, i.deadlineTs, i.windowSecs);
    if (kind === "hit-high" || kind === "hit-low") evidenceUrl = evidenceUrl.replace(/limit=\d+/, "limit=1000");
    if (evidenceUrl.length > 200) throw new Error(`evidence URL would be ${evidenceUrl.length} bytes; the registry allows 200`);
  }
  if ((kind === "fear-greed" || kind === "outperform") && !process.env.COINGECKO_API_KEY) {
    throw new Error("this market type is observed through the CoinGecko Pro API, so the keeper needs COINGECKO_API_KEY");
  }
  if (kind === "fear-greed") {
    // The index is one value per UTC day, so the market ends when a day does.
    if (i.deadlineTs % 86400 !== 0) throw new Error("a Fear & Greed market's deadline must be 00:00 UTC (the end of the day it is about)");
    if (!/^\d{1,2}$/.test(i.above) || Number(i.above) < 1 || Number(i.above) > 99) throw new Error("the index level must be a whole number from 1 to 99");
  }
  if (kind === "outperform" && !/^[a-z0-9-]+,[a-z0-9-]+$/.test(i.pool)) throw new Error('an outperform market needs two CoinGecko coin ids, like "solana,ethereum"');

  const threshold = parsePrice(i.above);
  let upper: Price | undefined;
  if (kind === "range") {
    if (!i.upper) throw new Error("a range market needs an upper line");
    upper = parsePrice(i.upper);
    if (upper.mantissa.toString().length > 8) throw new Error(`upper line ${i.upper} has more than 8 significant digits`);
    if (!(Number(i.upper) > Number(i.above))) throw new Error("the upper line must be above the lower line");
  }
  // The resolver records the observed mean to 10 significant digits, so a threshold with more digits
  // than that would be decided by rounding rather than by the price.
  if (threshold.mantissa.toString().length > 8) throw new Error(`threshold ${i.above} has more than 8 significant digits`);

  // Live phase must clear the on-chain launch rule with room for the keeper to be late by a minute.
  const liveSecs = i.deadlineTs - i.windowSecs - (now + i.challengeSecs);
  if (liveSecs < MIN_LIVE_SECS_AT_LAUNCH + 60) {
    throw new Error(`live trading would last ${liveSecs}s; need at least ${MIN_LIVE_SECS_AT_LAUNCH + 60}s. Move the deadline or shorten the challenge.`);
  }
  return { handle, threshold, upper, kind };
}

/** Pool checks against CoinGecko: enough liquidity, and the asset is the pool's base token. */
export async function checkPool(i: Pick<OpenTakeInput, "network" | "pool" | "asset" | "minLiquidity" | "kind">) {
  // A thin pool can be pushed across the threshold at the deadline by someone holding a side.
  const pool = await poolInfo(i.network, i.pool);
  if (pool.liquidityUsd < i.minLiquidity) {
    throw new Error(`pool ${pool.name} has $${Math.round(pool.liquidityUsd)} liquidity; minimum is $${i.minLiquidity}`);
  }
  // Settlement reads the pool's base-token price, so the asset must be the base token.
  const norm = (sym: string) => sym.replace(/^\$/, "").toUpperCase();
  if (!pool.baseSymbol || norm(pool.baseSymbol) !== norm(i.asset)) {
    throw new Error(`pool ${pool.name} has base token ${pool.baseSymbol ?? "unknown"}, not ${i.asset}; pick a pool where ${i.asset} is the base`);
  }
  return pool;
}

export async function openTake(i: OpenTakeInput): Promise<OpenedTake> {
  const { handle, threshold, upper, kind } = validateTake(i);
  // A single wick decides a "hit" market, so it needs a much deeper pool.
  if (usesPool(kind)) {
    const pool = await checkPool({ ...i, minLiquidity: kind === "hit-high" || kind === "hit-low" ? Math.max(i.minLiquidity, 500_000) : i.minLiquidity });
    // A hit line already behind the price would be decided by the first candle.
    if (kind === "hit-high" && !(Number(i.above) > pool.priceUsd)) throw new Error(`a hit line must be above the current price ($${pool.priceUsd})`);
    if (kind === "hit-low" && !(Number(i.above) < pool.priceUsd)) throw new Error(`a drop-to line must be below the current price ($${pool.priceUsd})`);
  }
  const { source, comparator } = partsOf(kind);

  // The pre-market (opening auction) runs to commitEnd, live trading to deadline - window.
  const commitEndTs = Math.floor(Date.now() / 1000) + i.challengeSecs;
  const tradingEndTs = i.deadlineTs - i.windowSecs;
  if (tradingEndTs - commitEndTs < MIN_LIVE_SECS_AT_LAUNCH) throw new Error("live trading would be too short; move the deadline or shorten the pre-market");

  // Terms, exactly as registered; the hash covers them.
  const terms: Terms = {
    version: 1,
    asset: i.asset,
    network: i.network,
    pool: i.pool,
    comparator,
    threshold,
    ...(upper ? { upper } : {}),
    observationWindowSecs: i.windowSecs,
    priceSource: source,
    commitEndTs,
    deadlineTs: i.deadlineTs,
  };
  const program = registry(curator);
  const config = await program.account.config.fetch(configPda());
  const id = config.takeCount.toNumber();
  const market = exchangePdas.market(id);
  // One transaction: if another take is registered first, the take address no longer matches
  // the count and both instructions fail together, so a market never points at the wrong take.
  const createMarket = await exchange(curator)
    .methods.createMarket(new BN(id), new BN(commitEndTs), new BN(tradingEndTs))
    .accountsPartial({ operator: curator.publicKey })
    .instruction();
  const register = await program.methods
    .registerTake({
      creatorHandle: handle,
      postUrl: i.post,
      creatorWallet: i.creatorWallet ? new PublicKey(i.creatorWallet) : null,
      creatorSide: i.side === "no" ? { no: {} } : { yes: {} },
      assetSymbol: terms.asset,
      network: terms.network,
      pool: terms.pool,
      comparator: comparator === "between" ? { between: { upper: priceToChain(upper!) } } : comparator === "below" ? { below: {} } : { above: {} },
      threshold: priceToChain(threshold),
      observationWindowSecs: i.windowSecs,
      priceSource: sourceToChain(source) as never,
      commitEndTs: new BN(commitEndTs),
      deadlineTs: new BN(i.deadlineTs),
      termsHash: Array.from(termsHash(terms)),
      quote: i.quote,
    })
    .accountsPartial({ take: takePda(id), betVault: market })
    .instruction();
  const signature = await program.provider.sendAndConfirm!(new Transaction().add(createMarket, register), [curator]);
  await pg()`
    INSERT INTO book_markets (take_id, market, min_total, auction_end_ts, trading_end_ts)
    VALUES (${id}, ${market.toBase58()}, ${i.minTotal}, ${commitEndTs}, ${tradingEndTs})`;

  return {
    id,
    question: termsQuestion(terms),
    take: takePda(id).toBase58(),
    betVault: market.toBase58(),
    commitEndTs,
    tradingEndTs,
    deadlineTs: i.deadlineTs,
    signature,
  };
}
