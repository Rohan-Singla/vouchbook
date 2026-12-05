"use client";
import type { PublicKey } from "@solana/web3.js";
import { betPayout } from "@pm-amm/sdk";

/** betPayout works in raw 6-decimal units (it floors its inputs); these are mUSDC. */
export const payout = (pool: number, stake: number, basis: number) =>
  betPayout(Math.round(pool * 1e6), Math.round(stake * 1e6), Math.round(basis * 1e6)) / 1e6;
import type { Position } from "./position";
import { backOdds, type Take } from "./takes";

/** Net mUSDC that moved between the wallet and one take's vault or market. */
export interface Flow {
  spent: number;
  received: number;
  txs: number;
  /** Block time of the latest transaction, unix seconds. */
  lastTs: number;
}

/**
 * Cash flows per take from the wallet's full history: every order, trade, claim and refund the
 * indexer recorded for it. Faucet top-ups touch no market, so they are not in it.
 */
export async function fetchFlows(_takes: Take[], owner: PublicKey): Promise<Map<number, Flow>> {
  const res = await fetch(`/api/flows?wallet=${owner.toBase58()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`flows HTTP ${res.status}`);
  const { flows } = (await res.json()) as { flows: (Flow & { takeId: number })[] };
  return new Map(flows.map(({ takeId, ...f }) => [takeId, f]));
}

/**
 * What the wallet's holdings on a take are worth now, in mUSDC. Settled positions use the actual
 * payout rule; open ones are marked at the current odds, so they are estimates.
 */
export function markValue(take: Take, pos: Position): { value: number; estimate: boolean } {
  const backTotal = take.backTotal;
  const fadeTotal = take.fadeTotal;
  const pot = backTotal + fadeTotal;
  const backP = backOdds(take) ?? 0.5;
  const share = (stake: number, sideTotal: number) => (sideTotal > 0 ? (stake / sideTotal) * pot : 0);

  if (take.phase === "refunded" || take.phase === "cancelled" || take.phase === "void") {
    return { value: pos.backStake + pos.fadeStake, estimate: take.phase === "void" };
  }
  if (take.resolution) {
    const backWon = take.resolution.outcome === take.creatorSide;
    const stake = backWon ? pos.backStake : pos.fadeStake;
    const winners = backWon ? backTotal : fadeTotal;
    const stakeValue = take.vault.settled ? payout(take.vault.payoutPool.toNumber() / 1e6, stake, winners) : share(stake, winners);
    return { value: stakeValue + (backWon ? pos.backShares : pos.fadeShares), estimate: !take.vault.settled };
  }
  const value =
    backP * (share(pos.backStake, backTotal) + pos.backShares) + (1 - backP) * (share(pos.fadeStake, fadeTotal) + pos.fadeShares);
  return { value, estimate: true };
}
