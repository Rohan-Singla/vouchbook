// Open a take: create its exchange market and register the terms on chain, in one transaction.
//
//   pnpm take:new --handle @someone --post https://x.com/... --asset SOL \
//     --pool Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE --above 67.5 \
//     --deadline 2026-12-06T00:00Z --challenge-mins 60 --quote "SOL closes above 67.5 tomorrow"
//     [--side yes] [--creator-wallet <pubkey>]
//
// --deadline also accepts "+30m" / "+2h". Timeline:
//   now ── challenge ──> commitEnd ── live trading ──> tradingEnd = deadline - window ── observation ──> deadline

import { parseArgs } from "node:util";
import type { MarketKind } from "@backtake/shared";
import { openTake } from "./open-take";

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
    // above | below | range | hit-high | hit-low | outperform | fear-greed
    kind: { type: "string", default: "above" },
    upper: { type: "string" },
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

const t = await openTake({
  handle: a.handle!,
  post: a.post!,
  quote: a.quote!,
  asset: a.asset!,
  network: a.network!,
  pool: a.pool!,
  kind: a.kind as MarketKind,
  above: a.above!,
  upper: a.upper,
  deadlineTs,
  challengeSecs: Number(a["challenge-mins"]) * 60,
  windowSecs: Number(a["window-secs"]),
  side: a.side as "yes" | "no",
  creatorWallet: a["creator-wallet"],
  minTotal: Number(a["min-total"]),
  minLiquidity: Number(a["min-liquidity"]),
});

const hms = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 19);
console.log(`take #${t.id}  ${t.question}`);
console.log(`  take      ${t.take}`);
console.log(`  market    ${t.betVault}`);
console.log(`  timeline  challenge until ${hms(t.commitEndTs)}, trading until ${hms(t.tradingEndTs)}, deadline ${hms(t.deadlineTs)} UTC`);
console.log(`  register  ${t.signature}`);
