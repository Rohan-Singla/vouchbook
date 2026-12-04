// Open a take: validate the terms, create its pm-AMM bet vault, then register them on-chain.
// Used by the take:new CLI and by the keeper for approved submissions.
//
// Timeline:
//   now ── challenge ──> commitEnd ── live trading ──> tradingEnd = deadline - window ── observation ──> deadline

import { BN } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import { MIN_LIVE_SECS_AT_LAUNCH, parsePrice, termsHash, termsQuestion, type Terms } from "@backtake/shared";
import { curator, fetchVault, pmAmm, registry, resolver } from "./env";
import { configPda, priceToChain, takePda } from "./registry";
import { poolInfo, publicEvidenceUrl } from "./price-source";

export interface OpenTakeInput {
  handle: string;
  post: string;
  quote: string;
  asset: string;
  network: string;
  pool: string;
  /** Plain decimal threshold, e.g. "67.5". */
  above: string;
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
  const evidenceUrl = publicEvidenceUrl(i.network, i.pool, i.deadlineTs, i.windowSecs);
  if (evidenceUrl.length > 200) throw new Error(`evidence URL would be ${evidenceUrl.length} bytes; the registry allows 200`);

  const threshold = parsePrice(i.above);
  // The resolver records the observed mean to 10 significant digits, so a threshold with more digits
  // than that would be decided by rounding rather than by the price.
  if (threshold.mantissa.toString().length > 8) throw new Error(`threshold ${i.above} has more than 8 significant digits`);

  // Live phase must clear the on-chain launch rule with room for the keeper to be late by a minute.
  const liveSecs = i.deadlineTs - i.windowSecs - (now + i.challengeSecs);
  if (liveSecs < MIN_LIVE_SECS_AT_LAUNCH + 60) {
    throw new Error(`live trading would last ${liveSecs}s; need at least ${MIN_LIVE_SECS_AT_LAUNCH + 60}s. Move the deadline or shorten the challenge.`);
  }
  return { handle, threshold };
}

/** Pool checks against CoinGecko: enough liquidity, and the asset is the pool's base token. */
export async function checkPool(i: Pick<OpenTakeInput, "network" | "pool" | "asset" | "minLiquidity">) {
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
  const { handle, threshold } = validateTake(i);
  await checkPool(i);

  const tradingEndTarget = i.deadlineTs - i.windowSecs;
  const deadlineLabel = new Date(i.deadlineTs * 1000).toISOString().slice(5, 16).replace("T", " ");
  const vaultName = `@${handle} ${i.asset}>${i.above} ${deadlineLabel}`.slice(0, 64);

  // 1. Bet vault. The chain stamps commit_end_ts / market_end_ts from its own clock, so read them
  // back and build the terms from what was actually created. The pool lookup above can take
  // seconds, so size the live phase from a fresh clock reading, with a 30s margin for the
  // transaction landing and chain clock skew.
  const nowAtCreate = Math.floor(Date.now() / 1000);
  const marketDurationSecs = tradingEndTarget - (nowAtCreate + i.challengeSecs) - 30;
  if (marketDurationSecs < MIN_LIVE_SECS_AT_LAUNCH + 30) {
    throw new Error(`live trading would last ${marketDurationSecs}s after the pool lookup; move the deadline or shorten the challenge`);
  }
  const amm = pmAmm(curator);
  const { betVaultPda } = await amm.send.createBetVault({
    name: vaultName,
    commitDurationSecs: i.challengeSecs,
    marketDurationSecs,
    minTotal: i.minTotal,
    lpBps: 5000,
    // The keeper resolves with RESOLVER_KEY, so the vault must name that key, not the curator.
    resolver: resolver.publicKey,
    voidGraceSecs: 24 * 3600,
  });
  const vault = await fetchVault(amm, new PublicKey(betVaultPda));
  const commitEndTs = vault.commitEndTs.toNumber();
  const tradingEndTs = vault.marketEndTs.toNumber();
  if (tradingEndTs > tradingEndTarget) throw new Error(`vault trading end ${tradingEndTs} is after window start ${tradingEndTarget}`);

  // 2. Registry.
  const terms: Terms = {
    version: 1,
    asset: i.asset,
    network: i.network,
    pool: i.pool,
    comparator: "above",
    threshold,
    observationWindowSecs: i.windowSecs,
    priceSource: "coingecko-onchain-ohlcv",
    commitEndTs,
    deadlineTs: i.deadlineTs,
  };
  const program = registry(curator);
  const config = await program.account.config.fetch(configPda());
  const id = config.takeCount.toNumber();
  const signature = await program.methods
    .registerTake({
      creatorHandle: handle,
      postUrl: i.post,
      creatorWallet: i.creatorWallet ? new PublicKey(i.creatorWallet) : null,
      creatorSide: i.side === "no" ? { no: {} } : { yes: {} },
      assetSymbol: terms.asset,
      network: terms.network,
      pool: terms.pool,
      comparator: { above: {} },
      threshold: priceToChain(threshold),
      observationWindowSecs: i.windowSecs,
      priceSource: { coinGeckoOnchainOhlcv: {} },
      commitEndTs: new BN(commitEndTs),
      deadlineTs: new BN(i.deadlineTs),
      termsHash: Array.from(termsHash(terms)),
      quote: i.quote,
    })
    .accounts({ betVault: new PublicKey(betVaultPda) })
    .rpc();

  return {
    id,
    question: termsQuestion(terms),
    take: takePda(id).toBase58(),
    betVault: betVaultPda.toString(),
    commitEndTs,
    tradingEndTs,
    deadlineTs: i.deadlineTs,
    signature,
  };
}
