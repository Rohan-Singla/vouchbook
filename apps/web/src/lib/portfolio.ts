"use client";
import type { PublicKey } from "@solana/web3.js";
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
 * What the wallet's holdings on a take are worth now, in mUSDC. Every position is shares (the
 * pre-market fills as shares too): a resolved market pays 1 per winning share, a void one 0.50 per
 * share, and an open one is marked at the current odds, so it is an estimate.
 */
export function markValue(take: Take, pos: Position): { value: number; estimate: boolean } {
  if (take.phase === "refunded" || take.phase === "cancelled") return { value: 0, estimate: false };
  if (take.phase === "void") return { value: (pos.backShares + pos.fadeShares) / 2, estimate: false };
  if (take.resolution) {
    const backWon = take.resolution.outcome === take.creatorSide;
    return { value: backWon ? pos.backShares : pos.fadeShares, estimate: false };
  }
  const backP = backOdds(take) ?? 0.5;
  return { value: backP * pos.backShares + (1 - backP) * pos.fadeShares, estimate: true };
}
