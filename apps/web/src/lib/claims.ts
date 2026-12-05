"use client";
import type { Program } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import type { VouchExchange } from "@backtake/shared";
import type { Position } from "./position";
import type { Take } from "./takes";

/** One payout waiting for this wallet's signature. The exchange only pays the owner. */
export interface Claim {
  take: Take;
  kind: "redeem" | "creator";
  label: string;
  /** mUSDC, from the payout rule; the pre-market bonus is not included. */
  amount: number;
}

/** What a position can collect right now: winning shares, or 0.50 a share on a void market. */
export function claimsFor(take: Take, pos: Position, owner?: PublicKey | null): Claim[] {
  const out: Claim[] = [];
  if (take.book.phase === "resolved" && pos.hasBetPosition) {
    const backWon = take.book.outcome === take.creatorSide;
    const amount = backWon ? pos.backShares : pos.fadeShares;
    if (amount > 0) out.push({ take, kind: "redeem", label: `Winning shares on #${take.id}`, amount });
  } else if (take.book.phase === "void" && pos.hasBetPosition) {
    out.push({ take, kind: "redeem", label: `Void market #${take.id}`, amount: (pos.backShares + pos.fadeShares) / 2 });
  }
  if (owner && take.book.creator?.equals(owner) && take.book.creatorCut > 0) {
    out.push({ take, kind: "creator", label: `Creator fee on #${take.id}`, amount: take.book.creatorCut });
  }
  return out;
}

export function sendClaim(program: Program<VouchExchange>, owner: PublicKey, c: Claim): Promise<string> {
  const market = c.take.book.market;
  return c.kind === "creator"
    ? program.methods.claimCreatorFee().accountsPartial({ market, creator: owner }).rpc()
    : program.methods.redeem().accountsPartial({ market, owner }).rpc();
}

/** Claims one after another (a browser wallet asks for each). Stops nothing on a failure. */
export async function claimAll(program: Program<VouchExchange>, owner: PublicKey, claims: Claim[], onEach?: (c: Claim, ok: boolean) => void) {
  let paid = 0;
  let failed = 0;
  for (const c of claims) {
    try {
      await sendClaim(program, owner, c);
      paid += c.amount;
      onEach?.(c, true);
    } catch {
      failed += 1;
      onEach?.(c, false);
    }
  }
  return { paid, failed };
}
