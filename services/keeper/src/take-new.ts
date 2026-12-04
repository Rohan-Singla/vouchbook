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
import { curator, fetchVault, pmAmm, registry } from "./env";
import { configPda, priceToChain, takePda } from "./registry";
import { poolInfo } from "./price-source";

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

const windowSecs = Number(a["window-secs"]);
const challengeSecs = Number(a["challenge-mins"]) * 60;
const tradingEndTarget = deadlineTs - windowSecs;
// Live phase must clear the on-chain launch rule with room for the keeper to be late by a minute.
const liveSecs = tradingEndTarget - (now + challengeSecs);
if (liveSecs < MIN_LIVE_SECS_AT_LAUNCH + 60) {
  throw new Error(`live trading would last ${liveSecs}s; need at least ${MIN_LIVE_SECS_AT_LAUNCH + 60}s. Move the deadline or shorten the challenge.`);
}

// A thin pool can be pushed across the threshold at the deadline by someone holding a side.
const pool = await poolInfo(a.network!, a.pool!);
if (pool.liquidityUsd < Number(a["min-liquidity"])) {
  throw new Error(`pool ${pool.name} has $${Math.round(pool.liquidityUsd)} liquidity; minimum is $${a["min-liquidity"]}`);
}
console.log(`pool ${pool.name}: liquidity $${Math.round(pool.liquidityUsd).toLocaleString()}, price $${pool.priceUsd}`);

const threshold = parsePrice(a.above!);
const handle = a.handle!.replace(/^@/, "");
const deadlineLabel = new Date(deadlineTs * 1000).toISOString().slice(5, 16).replace("T", " ");
const vaultName = `@${handle} ${a.asset}>${a.above} ${deadlineLabel}`.slice(0, 64);

// 1. Bet vault. The chain stamps commit_end_ts / market_end_ts from its own clock, so read them
// back and build the terms from what was actually created. Market end may drift a few seconds
// earlier than the target, never later than tradingEndTarget by more than clock skew.
const amm = pmAmm(curator);
const { betVaultPda } = await amm.send.createBetVault({
  name: vaultName,
  commitDurationSecs: challengeSecs,
  marketDurationSecs: liveSecs - 5,
  minTotal: Number(a["min-total"]),
  lpBps: 5000,
  resolver: curator.publicKey,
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
