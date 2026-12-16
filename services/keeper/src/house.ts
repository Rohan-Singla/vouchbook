// The house: a temporary market maker for the pre-market. A pm-AMM market only goes live when its
// pre-market reaches its minimum with orders on both sides, and strangers rarely fill both, so a
// third of markets were refunded. The house places one order on each side of every listed
// pre-market, split by its own estimate of the odds, so the market always goes live and opens at
// a sensible price. Once the market ends, the keeper claims (or refunds) the house's money.
//
// The estimate is a plain lognormal model: today's price, the line, the time left and an assumed
// volatility (HOUSE_VOL, default 80% a year). It is a starting point for the crowd to move, not a
// forecast.

import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { BetVaultAccount } from "@pm-amm/sdk";
import { pg } from "@backtake/db";
import { HOUSE_WALLET, USDC_MINT, comparatorFromChain, sourceFromChain, stopFromChain, type Price } from "@backtake/shared";
import { connection, loadKeypair, pmAmm } from "./env";
import { poolInfo } from "./price-source";
import { priceFromChain, variant } from "./registry";

const ENABLED = process.env.HOUSE !== "0";
/** The house puts at least this much in, or the market's minimum if that is more, up to HOUSE_MAX. */
const SEED = Number(process.env.HOUSE_SEED ?? 20);
const MAX = Number(process.env.HOUSE_MAX ?? 60);
const VOL = Number(process.env.HOUSE_VOL ?? 0.8);
/** Seed no later than this before the pre-market ends, so the transaction lands in time. */
const SEED_BEFORE_END_SECS = 30;
/** Ask the faucet for more when the house drops below this. */
const LOW_USDC = 100;
const TOP_UP_EVERY_MS = 10 * 60_000;
/** Give up claiming after this many failures; the error stays on the row for a person to look at. */
const MAX_ATTEMPTS = 30;
/**
 * Wait this long after a send before trying again: a send that threw may still land (confirmations
 * time out on devnet), and the chain is only read once it has had time to. With MAX_ATTEMPTS this
 * keeps a claim retrying for about two and a half hours.
 */
const RETRY_SECS = 300;
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

const house = ENABLED ? loadKeypair("house") : null;
// Everything else (scores, the feed, notifications, tails) leaves the house out by this address, so
// a different key here would quietly count house money as trading.
if (house && house.publicKey.toBase58() !== HOUSE_WALLET)
  throw new Error(`keys/house.json is ${house.publicKey.toBase58()}, but HOUSE_WALLET is ${HOUSE_WALLET}: update one to match, or run with HOUSE=0`);
const amm = house ? pmAmm(house) : null;
/** Markets whose seed is done, so later ticks skip the database. */
const seeded = new Set<number>();

type Take = {
  status: object;
  commitEndTs: { toNumber(): number };
  deadlineTs: { toNumber(): number };
  betVault: import("@solana/web3.js").PublicKey;
  network: string;
  pool: string;
  comparator: object;
  priceSource: object;
  threshold: { mantissa: { toString(): string }; expo: number };
};

const num = (p: Price) => Number(p.mantissa) * 10 ** p.expo;

/** Standard normal CDF (Abramowitz and Stegun 7.1.26), plenty for a seed price. */
export function cdf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/**
 * The chance a driftless lognormal price starting at `spot` reaches `hi` before `lo`, within a
 * total variance of `variance` (log units). Worked on a symmetric random walk between the two
 * levels, with steps small next to both the gap and the deviation (sqrt(variance)) so near and far
 * levels both come out right. When that would take too many steps, the time is long next to the
 * gap, and the no-deadline answer (the start's position between the levels) is used.
 */
export function chanceHighFirst(spot: number, hi: number, lo: number, variance: number): number {
  if (spot >= hi) return 1;
  if (spot <= lo) return 0;
  const [x, a, b] = [Math.log(spot), Math.log(lo), Math.log(hi)];
  const width = b - a;
  const MAX_STEPS = 40_000;
  const MAX_CELLS = 4_000;
  const dx = Math.max(Math.min(width / 20, Math.sqrt(variance) / 8), width / MAX_CELLS);
  if (variance / (dx * dx) > MAX_STEPS) return (x - a) / width;
  // Cells span the gap exactly, and the step count comes from that exact step. The start sits
  // between two cells, split so the no-deadline answer, which is linear in log price, stays exact.
  const cells = Math.round(width / dx);
  const step = width / cells;
  const steps = Math.round(variance / (step * step));
  const pos = (x - a) / step;
  const i0 = Math.floor(pos);
  let p = new Float64Array(cells + 1);
  let q = new Float64Array(cells + 1);
  // Kept off the two edge cells, which count as already reached: a start one cell from a level has
  // not touched it, and with very few steps that would otherwise decide the answer.
  const inside = (i: number) => Math.min(cells - 1, Math.max(1, i));
  p[inside(i0)] += 1 - (pos - i0);
  p[inside(i0 + 1)] += pos - i0;
  let up = 0;
  for (let n = 0; n < steps; n++) {
    q.fill(0);
    for (let i = 1; i < cells; i++) {
      if (!p[i]) continue;
      q[i - 1] += p[i] / 2;
      q[i + 1] += p[i] / 2;
    }
    up += q[cells];
    q[0] = 0;
    q[cells] = 0;
    [p, q] = [q, p];
  }
  return up;
}

/** z from -4 to 4 in steps of 0.25, weighted by the normal density and normalised to sum to 1. */
const START_GRID: [number, number][] = (() => {
  const zs = Array.from({ length: 33 }, (_, i) => -4 + i * 0.25);
  const ws = zs.map((z) => Math.exp((-z * z) / 2));
  const total = ws.reduce((a, b) => a + b, 0);
  return zs.map((z, i) => [z, ws[i] / total]);
})();

/**
 * The house's chance the market resolves Yes, 5% to 95%. Pool markets use the price model; Fear &
 * Greed and outperform markets have no price to model and open at even odds. `second` is a range's
 * upper line or a trade's stop.
 */
export function chanceOfYes(kind: { source: string; comparator: string }, spot: number, line: number, second: number | null, secsLeft: number, preSecs = 0): number {
  const sd = VOL * Math.sqrt(Math.max(secsLeft, 60) / (365 * 86400));
  // A trade counts touches only after the pre-market, but the price still moves during it: average
  // over where it may start, on a grid of the pre-market's lognormal move. A fine grid, because the
  // answer jumps at the two levels; starts outside them cost nothing.
  const sdPre = VOL * Math.sqrt(Math.max(preSecs, 0) / (365 * 86400));
  const fromStart = (f: (start: number) => number) => (sdPre > 0 ? START_GRID.reduce((sum, [z, w]) => sum + w * f(spot * Math.exp(sdPre * z)), 0) : f(spot));
  const above = (l: number) => cdf(Math.log(spot / l) / sd); // chance the price ends above l
  let p = 0.5;
  if (kind.source === "coingecko-onchain-ohlcv") {
    if (kind.comparator === "between" && second) p = above(line) - above(second);
    else p = kind.comparator === "below" ? 1 - above(line) : above(line);
  } else if (kind.source === "coingecko-onchain-high") {
    // Touching a level above is about twice as likely as ending above it (reflection principle).
    p = spot >= line ? 1 : 2 * above(line);
  } else if (kind.source === "coingecko-onchain-low") {
    p = spot <= line ? 1 : 2 * (1 - above(line));
  } else if (kind.source === "coingecko-onchain-first-high" && second) {
    p = fromStart((s) => chanceHighFirst(s, line, second, sd * sd));
  } else if (kind.source === "coingecko-onchain-first-low" && second) {
    // A short is the long's mirror: in 1/price its take profit is the level above.
    p = fromStart((s) => chanceHighFirst(1 / s, 1 / line, 1 / second, sd * sd));
  }
  return Math.min(0.95, Math.max(0.05, p));
}

/**
 * Seeds a listed market's pre-market once. Called from the keeper's open step, under its lease, so
 * only one keeper acts on a market; the row is written first so a second keeper never seeds too. A
 * send that throws can still land, so a retry waits RETRY_SECS, reads the house's bet position on
 * chain, and places only the side that is missing.
 */
export async function seed(id: number, take: Take, vault: BetVaultAccount, now: number, log: (msg: string) => void) {
  if (!amm || !house || seeded.has(id) || vault.launched || now > take.commitEndTs.toNumber() - SEED_BEFORE_END_SECS) return;
  // A minimum above what the house may put in cannot be met by the house: its money would only sit
  // there until the refund.
  if (vault.minTotal.toNumber() > MAX * 1e6) return void seeded.add(id);
  const [hidden] = await pg()`SELECT 1 FROM hidden_markets WHERE take_id = ${id}`;
  if (hidden) return;

  const [row] = await pg()`SELECT sig, yes_usdc, no_usdc, extract(epoch FROM tried_at)::bigint AS tried FROM house_seeds WHERE take_id = ${id}`;
  let yes: number;
  let no: number;
  let p: number | null = null;
  if (row) {
    if (row.sig !== null) return void seeded.add(id);
    if (now - Number(row.tried) < RETRY_SECS) return;
    const claimed = await pg()`UPDATE house_seeds SET tried_at = now() WHERE take_id = ${id} AND sig IS NULL
      AND tried_at <= now() - make_interval(secs => ${RETRY_SECS}) RETURNING 1`;
    if (!claimed.length) return;
    yes = Number(row.yes_usdc);
    no = Number(row.no_usdc);
  } else {
    const source = sourceFromChain(take.priceSource);
    const { comparator, upper } = comparatorFromChain(take.comparator);
    const stop = stopFromChain(take.priceSource);
    // A trade only counts touches after the pre-market; the pre-market itself moves where it starts.
    const commitEnd = take.commitEndTs.toNumber();
    const secsCounted = take.deadlineTs.toNumber() - (stop ? Math.max(now, commitEnd) : now);
    const preSecs = stop ? Math.max(0, commitEnd - now) : 0;
    // No price (pool lookup down, pool delisted) means even odds, not no seed.
    let spot = 0;
    if (source.startsWith("coingecko-onchain")) spot = (await poolInfo(take.network, take.pool).catch(() => null))?.priceUsd ?? 0;
    const line = num(priceFromChain(take.threshold as never));
    p = spot > 0 ? chanceOfYes({ source, comparator }, spot, line, upper ? num(upper) : stop ? num(stop) : null, secsCounted, preSecs) : 0.5;
    // In raw micro-units, with No taking the remainder, so the two orders add up to the total
    // exactly: rounding each side on its own can land a micro-unit under the market's minimum.
    const totalRaw = Math.min(MAX * 1e6, Math.max(SEED * 1e6, vault.minTotal.toNumber()));
    const yesRaw = Math.max(1e6, Math.round(totalRaw * p));
    yes = yesRaw / 1e6;
    no = Math.max(1e6, totalRaw - yesRaw) / 1e6;
    const claimed = await pg()`INSERT INTO house_seeds (take_id, yes_usdc, no_usdc, p_yes) VALUES (${id}, ${yes}, ${no}, ${p})
      ON CONFLICT DO NOTHING RETURNING take_id`;
    if (!claimed.length) return;
  }
  try {
    // The chain, not the indexer, says what already landed: the indexer can lag.
    const pos = row ? await amm.fetchBetPosition(take.betVault, house.publicKey) : null;
    const sigs: string[] = [];
    if (!(pos && pos.yesAmount.toNumber() > 0)) sigs.push(await amm.send.betCommit(take.betVault, "yes", exact(yes)));
    if (!(pos && pos.noAmount.toNumber() > 0)) sigs.push(await amm.send.betCommit(take.betVault, "no", exact(no)));
    await pg()`UPDATE house_seeds SET sig = ${sigs.join(",") || "placed earlier"}, error = NULL WHERE take_id = ${id}`;
    seeded.add(id);
    log(`house seeded ${yes} Yes / ${no} No${p === null ? " (retry)" : ` (estimate ${(p * 100).toFixed(0)}% Yes)`}`);
  } catch (e) {
    await pg()`UPDATE house_seeds SET error = ${String((e as Error)?.message ?? e).slice(0, 300)} WHERE take_id = ${id}`;
    throw e;
  }
}

/**
 * The SDK turns an amount into raw units with Math.floor(amount * 1e6), and 46.18 * 1e6 is
 * 46179999.99...; half a raw unit more makes the floor land on the intended amount.
 */
const exact = (usdc: number) => (Math.round(usdc * 1e6) + 0.5) / 1e6;

/** True once the market is over and the house has something to claim or be refunded. */
export function settleable(take: Take, vault: BetVaultAccount, now: number) {
  const status = variant(take.status);
  return (status === "resolved" && vault.settled) || (status === "void" && vault.voided) || ((status === "refunded" || status === "cancelled") && !vault.launched && now >= take.commitEndTs.toNumber());
}

/**
 * Claims the house's money back from markets that have ended: winnings or a pro-rata refund once
 * the vault is settled or voided, the full order once a refunded or cancelled pre-market is over.
 */
export async function settle(id: number, take: Take, vault: BetVaultAccount, row: { attempts: number; tried: number }, now: number, log: (msg: string) => void) {
  if (!amm || !settleable(take, vault, now)) return;
  if (row.attempts > 0 && now - row.tried < RETRY_SECS) return;
  const status = variant(take.status);
  const send = status === "resolved" || status === "void" ? () => amm.send.claimBet(take.betVault) : () => amm.send.refundBet(take.betVault);
  try {
    const sig = await send();
    await pg()`UPDATE house_seeds SET settled_at = now(), error = NULL WHERE take_id = ${id}`;
    log(`house claimed back: ${sig}`);
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).split("\n")[0].slice(0, 300);
    const attempts = row.attempts + 1;
    // A losing side, or a seed that never landed, has nothing to claim; after MAX_ATTEMPTS spaced
    // RETRY_SECS apart the row is closed with the reason kept.
    await pg()`UPDATE house_seeds SET attempts = ${attempts}, error = ${msg}, tried_at = now(),
      settled_at = CASE WHEN ${attempts} >= ${MAX_ATTEMPTS} THEN now() ELSE NULL END WHERE take_id = ${id}`;
    log(`house claim failed (${attempts}/${MAX_ATTEMPTS}): ${msg}`);
  }
}

let lastTopUp = 0;
/** Keeps the house funded from the devnet faucet, at most once per TOP_UP_EVERY_MS. */
export async function topUp(out: (line: string) => void) {
  if (!house || Date.now() - lastTopUp < TOP_UP_EVERY_MS) return;
  lastTopUp = Date.now();
  const ata = getAssociatedTokenAddressSync(USDC_MINT, house.publicKey);
  const usdc = Number((await connection.getTokenAccountBalance(ata).catch(() => null))?.value.uiAmount ?? 0);
  if (usdc >= LOW_USDC) return;
  const res = await fetch(FAUCET_URL, {
    signal: AbortSignal.timeout(20_000),
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: house.publicKey.toBase58(), role: "player" }),
  }).catch(() => null);
  out(`house: ${usdc} mUSDC, faucet ${res?.ok ? "topped it up" : `refused (${res?.status ?? "unreachable"})`}`);
}
