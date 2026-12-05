"use client";
import type { PmAmmClient } from "@pm-amm/sdk";
import { markValue } from "./portfolio";
import type { Position } from "./position";
import type { Take } from "./takes";

/** One payout waiting for this wallet's signature. pm-AMM only pays the owner, so nobody can claim for you. */
export interface Claim {
  take: Take;
  kind: "winnings" | "shares" | "refund" | "void";
  label: string;
  /** mUSDC, from the payout rule (an estimate for a void refund). */
  amount: number;
}

/** What a position can collect right now. */
export function claimsFor(take: Take, pos: Position): Claim[] {
  const out: Claim[] = [];
  const now = Math.floor(Date.now() / 1000);
  if (take.resolution) {
    const backWon = take.resolution.outcome === take.creatorSide;
    const stake = backWon ? pos.backStake : pos.fadeStake;
    const shares = backWon ? pos.backShares : pos.fadeShares;
    if (pos.hasBetPosition && stake > 0 && take.vault.settled) {
      const { value } = markValue(take, { ...pos, backShares: 0, fadeShares: 0 });
      out.push({ take, kind: "winnings", label: `Pre-market winnings on #${take.id}`, amount: value });
    }
    if (shares > 0 && take.market?.resolved) out.push({ take, kind: "shares", label: `Winning shares on #${take.id}`, amount: shares });
  } else if ((take.phase === "refunded" || take.phase === "cancelled") && pos.hasBetPosition && !take.vault.launched && now >= take.commitEndTs) {
    out.push({ take, kind: "refund", label: `Refund on #${take.id}`, amount: pos.backStake + pos.fadeStake });
  } else if (take.phase === "void" && pos.hasBetPosition && take.vault.voided) {
    out.push({ take, kind: "void", label: `Void refund on #${take.id}`, amount: pos.backStake + pos.fadeStake });
  }
  return out;
}

export function sendClaim(client: PmAmmClient, c: Claim): Promise<string> {
  switch (c.kind) {
    case "winnings":
    case "void":
      return client.send.claimBet(c.take.betVault);
    case "shares":
      return client.send.claimWinnings(c.take.vault.market);
    case "refund":
      return client.send.refundBet(c.take.betVault);
  }
}

/** Claims one after another (a browser wallet asks for each). Stops nothing on a failure. */
export async function claimAll(client: PmAmmClient, claims: Claim[], onEach?: (c: Claim, ok: boolean) => void) {
  let paid = 0;
  let failed = 0;
  for (const c of claims) {
    try {
      await sendClaim(client, c);
      paid += c.amount;
      onEach?.(c, true);
    } catch {
      failed += 1;
      onEach?.(c, false);
    }
  }
  return { paid, failed };
}
