"use client";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { ParsedTransactionWithMeta, PublicKey } from "@solana/web3.js";
import { betPayout } from "@pm-amm/sdk";

/** betPayout works in raw 6-decimal units (it floors its inputs); these are mUSDC. */
export const payout = (pool: number, stake: number, basis: number) =>
  betPayout(Math.round(pool * 1e6), Math.round(stake * 1e6), Math.round(basis * 1e6)) / 1e6;
import { USDC_MINT } from "@backtake/shared";
import { connection } from "./chain";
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
 * Cash flows per take from the wallet's own mUSDC history: every transaction touching its mUSDC
 * account, attributed to the take whose bet vault or market it references. Faucet top-ups touch
 * neither, so they are ignored. Read from chain, so it is the same in any browser or wallet.
 */
export async function fetchFlows(takes: Take[], owner: PublicKey): Promise<Map<number, Flow>> {
  const conn = connection();
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  const sigs = await conn.getSignaturesForAddress(ata, { limit: 300 });
  const byKey = new Map<string, number>();
  for (const t of takes) {
    byKey.set(t.betVault.toBase58(), t.id);
    if (t.vault.launched) byKey.set(t.vault.market.toBase58(), t.id);
  }

  const txs: (ParsedTransactionWithMeta | null)[] = [];
  const ok = sigs.filter((s) => !s.err).map((s) => s.signature);
  for (let i = 0; i < ok.length; i += 20) {
    txs.push(...(await conn.getParsedTransactions(ok.slice(i, i + 20), { maxSupportedTransactionVersion: 0 })));
  }

  const flows = new Map<number, Flow>();
  const me = owner.toBase58();
  const mint = USDC_MINT.toBase58();
  for (const tx of txs) {
    if (!tx?.meta) continue;
    const id = tx.transaction.message.accountKeys.map((k) => byKey.get(k.pubkey.toBase58())).find((x) => x !== undefined);
    if (id === undefined) continue;
    const amount = (list: typeof tx.meta.preTokenBalances) =>
      Number(list?.find((b) => b.owner === me && b.mint === mint)?.uiTokenAmount.uiAmount ?? 0);
    const delta = amount(tx.meta.postTokenBalances) - amount(tx.meta.preTokenBalances);
    const f = flows.get(id) ?? { spent: 0, received: 0, txs: 0, lastTs: 0 };
    f.lastTs = Math.max(f.lastTs, tx.blockTime ?? 0);
    if (delta < 0) f.spent += -delta;
    else f.received += delta;
    f.txs += 1;
    flows.set(id, f);
  }
  return flows;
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
