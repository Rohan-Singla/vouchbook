// Open a take: create its pm-AMM bet vault, then register the terms on-chain.
//
//   pnpm take:new --handle @someone --post https://x.com/... --asset SOL \
//     --pool Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE --above 67.5 \
//     --deadline 2026-12-06T00:00Z --challenge-mins 60 --quote "SOL closes above 67.5 tomorrow"
//     [--side yes] [--creator-wallet <pubkey>]
//
// --deadline also accepts "+30m" / "+2h". Timeline:
//   now ── challenge ──> commitEnd ── live trading ──> tradingEnd = deadline - window ── observation ──> deadline

import { parseArgs } from "node:util";
import { BN } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import { MIN_LIVE_SECS_AT_LAUNCH, parsePrice, termsHash, termsQuestion, type Terms } from "@backtake/shared";
import { curator, fetchVault, pmAmm, registry, resolver } from "./env";
import { configPda, priceToChain, takePda } from "./registry";
import { poolInfo, publicEvidenceUrl } from "./price-source";

const { values: a } = parseArgs({
  options: {
    handle: { type: "string" },
    post: { type: "string" },
    asset: { type: "string" },
    network: { type: "string", default: "solana" },
    pool: { type: "string" },
    above: { type: "string" },
    deadline: { type: "string" },
    "challenge-mins": { type: "string", default: "60" },
    "window-secs": { type: "string", default: "300" },
    side: { type: "string", default: "yes" },
    "creator-wallet": { type: "string" },
    "min-total": { type: "string", default: "2" },
    quote: { type: "string", default: "" },
    "min-liquidity": { type: "string", default: "50000" },
  },
});

for (const k of ["handle", "post", "asset", "pool", "above", "deadline"] as const) {
  if (!a[k]) throw new Error(`--${k} is required`);
}

const now = Math.floor(Date.now() / 1000);
const rel = a.deadline!.match(/^\+(\d+)([mh])$/);
const deadlineTs = rel
  ? Math.ceil((now + Number(rel[1]) * (rel[2] === "h" ? 3600 : 60)) / 60) * 60
  : Math.floor(Date.parse(a.deadline!) / 1000);
if (!Number.isFinite(deadlineTs) || deadlineTs % 60 !== 0) throw new Error("deadline must land on a whole minute");

// Validate everything before the bet vault is created, so a bad flag cannot leave an orphan vault.
const intArg = (name: "window-secs" | "challenge-mins" | "min-total" | "min-liquidity") => {
  const n = Number(a[name]);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`--${name} must be a positive whole number, got "${a[name]}"`);
  return n;
};
const windowSecs = intArg("window-secs");
if (windowSecs % 60 !== 0) throw new Error("--window-secs must be whole minutes (the settlement averages 1-minute candles)");
const challengeSecs = intArg("challenge-mins") * 60;
const minTotal = intArg("min-total");
const minLiquidity = intArg("min-liquidity");
if (a.side !== "yes" && a.side !== "no") throw new Error(`--side must be yes or no, got "${a.side}"`);

// Registry field limits (programs/take_registry: MAX_HANDLE, MAX_URL, MAX_QUOTE, MAX_SYMBOL, MAX_NETWORK, MAX_POOL).
const handle = a.handle!.replace(/^@/, "");
const limits: [string, string, number][] = [
  ["handle", handle, 32],
  ["post", a.post!, 200],
  ["quote", a.quote!, 280],
  ["asset", a.asset!, 16],
  ["network", a.network!, 16],
  ["pool", a.pool!, 64],
];
for (const [name, value, max] of limits) {
  if (Buffer.byteLength(value) > max) throw new Error(`--${name} is ${Buffer.byteLength(value)} bytes; the registry allows ${max}`);
}
const evidenceUrl = publicEvidenceUrl(a.network!, a.pool!, deadlineTs, windowSecs);
if (evidenceUrl.length > 200) throw new Error(`evidence URL would be ${evidenceUrl.length} bytes; the registry allows 200`);
const tradingEndTarget = deadlineTs - windowSecs;
// Live phase must clear the on-chain launch rule with room for the keeper to be late by a minute.
const liveSecs = tradingEndTarget - (now + challengeSecs);
if (liveSecs < MIN_LIVE_SECS_AT_LAUNCH + 60) {
  throw new Error(`live trading would last ${liveSecs}s; need at least ${MIN_LIVE_SECS_AT_LAUNCH + 60}s. Move the deadline or shorten the challenge.`);
}

// A thin pool can be pushed across the threshold at the deadline by someone holding a side.
const pool = await poolInfo(a.network!, a.pool!);
if (pool.liquidityUsd < minLiquidity) {
  throw new Error(`pool ${pool.name} has $${Math.round(pool.liquidityUsd)} liquidity; minimum is $${minLiquidity}`);
}
// Settlement reads the pool's base-token price, so the asset must be the base token.
const norm = (sym: string) => sym.replace(/^\$/, "").toUpperCase();
if (!pool.baseSymbol || norm(pool.baseSymbol) !== norm(a.asset!)) {
  throw new Error(`pool ${pool.name} has base token ${pool.baseSymbol ?? "unknown"}, not ${a.asset}; pick a pool where ${a.asset} is the base`);
}
console.log(`pool ${pool.name}: liquidity $${Math.round(pool.liquidityUsd).toLocaleString()}, price $${pool.priceUsd}`);

const threshold = parsePrice(a.above!);
// The resolver records the observed mean to 10 significant digits, so a threshold with more digits
// than that would be decided by rounding rather than by the price.
if (threshold.mantissa.toString().length > 8) throw new Error(`--above ${a.above} has more than 8 significant digits`);
const deadlineLabel = new Date(deadlineTs * 1000).toISOString().slice(5, 16).replace("T", " ");
const vaultName = `@${handle} ${a.asset}>${a.above} ${deadlineLabel}`.slice(0, 64);

// 1. Bet vault. The chain stamps commit_end_ts / market_end_ts from its own clock, so read them
// back and build the terms from what was actually created. Market end may drift a few seconds
// earlier than the target, never later than tradingEndTarget by more than clock skew.
// The pool lookup above can take seconds, so size the live phase from a fresh clock reading, with
// a 30s margin for the transaction landing and chain clock skew.
const nowAtCreate = Math.floor(Date.now() / 1000);
const marketDurationSecs = tradingEndTarget - (nowAtCreate + challengeSecs) - 30;
if (marketDurationSecs < MIN_LIVE_SECS_AT_LAUNCH + 30) {
  throw new Error(`live trading would last ${marketDurationSecs}s after the pool lookup; move the deadline or shorten the challenge`);
}
const amm = pmAmm(curator);
const { betVaultPda } = await amm.send.createBetVault({
  name: vaultName,
  commitDurationSecs: challengeSecs,
  marketDurationSecs,
  minTotal,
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
  asset: a.asset!,
  network: a.network!,
  pool: a.pool!,
  comparator: "above",
  threshold,
  observationWindowSecs: windowSecs,
  priceSource: "coingecko-onchain-ohlcv",
  commitEndTs,
  deadlineTs,
};
const program = registry(curator);
const config = await program.account.config.fetch(configPda());
const id = config.takeCount.toNumber();
const sig = await program.methods
  .registerTake({
    creatorHandle: handle,
    postUrl: a.post!,
    creatorWallet: a["creator-wallet"] ? new PublicKey(a["creator-wallet"]) : null,
    creatorSide: a.side === "no" ? { no: {} } : { yes: {} },
    assetSymbol: terms.asset,
    network: terms.network,
    pool: terms.pool,
    comparator: { above: {} },
    threshold: priceToChain(threshold),
    observationWindowSecs: windowSecs,
    priceSource: { coinGeckoOnchainOhlcv: {} },
    commitEndTs: new BN(commitEndTs),
    deadlineTs: new BN(deadlineTs),
    termsHash: Array.from(termsHash(terms)),
    quote: a.quote!,
  })
  .accounts({ betVault: new PublicKey(betVaultPda) })
  .rpc();

const t = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 19);
console.log(`take #${id}  ${termsQuestion(terms)}`);
console.log(`  take      ${takePda(id)}`);
console.log(`  vault     ${betVaultPda}`);
console.log(`  timeline  challenge until ${t(commitEndTs)}, trading until ${t(tradingEndTs)}, deadline ${t(deadlineTs)} UTC`);
console.log(`  register  ${sig}`);
