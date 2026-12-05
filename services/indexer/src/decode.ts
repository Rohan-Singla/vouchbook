import type { ParsedTransactionWithMeta, PartiallyDecodedInstruction, TokenBalance } from "@solana/web3.js";
import { USDC_MINT, type ChainEvent } from "@backtake/shared";
import { ammReader } from "@backtake/chain";

/** What the decoder needs to know about the take a transaction belongs to. */
export interface TakeInfo {
  id: number;
  vault: string;
  market: string | null;
  creatorSide: "yes" | "no";
  yesMint: string | null;
  noMint: string | null;
  /** Market.winningSide once resolved, so a claim of winnings can name the side it paid. */
  winner: "yes" | "no" | null;
}

type Decoded = { name: string; data: Record<string, unknown> };
/** Anchor's Borsh instruction coder; its public interface type leaves decode out. */
type Decoder = { decode(data: string, encoding: "base58"): Decoded | null };

const USDC = USDC_MINT.toBase58();
const lower = (e: unknown) => Object.keys(e as object)[0].toLowerCase();
const raw = (v: unknown) => BigInt(String(v));

/**
 * The pm-AMM instructions in one transaction as chain events. Port of the web app's activity
 * decoder (apps/web/src/lib/activity.ts) with exact integer amounts: the instruction's own amount
 * argument where it states what the user paid in, token balance deltas for what came out.
 * Only top-level instructions are read; our users call pm-AMM directly, never through a CPI.
 * `onLaunch` reports the market address a launch created, before the registry map knows it.
 */
export function decodeTx(tx: ParsedTransactionWithMeta, sig: string, take: TakeInfo, onLaunch?: (market: string) => void): ChainEvent[] {
  const amm = ammReader();
  const meta = tx.meta;
  if (!meta || meta.err) return [];
  const balance = (list: TokenBalance[] | null | undefined, owner: string, mint: string) =>
    BigInt(list?.find((b) => b.owner === owner && b.mint === mint)?.uiTokenAmount.amount ?? "0");
  const delta = (owner: string | null, mint: string | null) =>
    owner && mint ? balance(meta.postTokenBalances, owner, mint) - balance(meta.preTokenBalances, owner, mint) : 0n;
  const action = (side: "yes" | "no") => (side === take.creatorSide ? "back" : "fade");

  const out: ChainEvent[] = [];
  tx.transaction.message.instructions.forEach((ix, index) => {
    if (!ix.programId.equals(amm.programId) || !("data" in ix)) return;
    const pix = ix as PartiallyDecodedInstruction;
    let d: Decoded | null = null;
    try {
      d = (amm.program.coder.instruction as unknown as Decoder).decode(pix.data, "base58");
    } catch {
      return;
    }
    if (!d) return;
    const signer = pix.accounts[0]?.toBase58() ?? null;
    const base: ChainEvent = {
      id: `${sig}:${index}`,
      signature: sig,
      slot: tx.slot,
      ts: tx.blockTime ?? 0,
      takeId: take.id,
      kind: "order",
      wallet: signer,
      side: null,
      action: null,
      usdc: 0,
      shares: 0,
      yesPrice: null,
    };
    const push = (e: Partial<ChainEvent>) => out.push({ ...base, ...e });
    const usdcOut = () => Number(delta(signer, USDC));

    switch (d.name) {
      case "betCommit": {
        const side = lower(d.data.side) as "yes" | "no";
        push({ kind: "order", side, action: action(side), usdc: Number(raw(d.data.amount)) });
        break;
      }
      case "swap": {
        const dir = lower(d.data.direction);
        const amountIn = Number(raw(d.data.amountIn));
        if (dir === "usdctoyes" || dir === "usdctono") {
          const side = dir === "usdctoyes" ? "yes" : "no";
          // The 2% fee comes off the input, so amount_in is exactly what the user paid.
          push({ kind: "buy", side, action: action(side), usdc: amountIn, shares: Number(delta(signer, side === "yes" ? take.yesMint : take.noMint)) });
        } else if (dir === "yestousdc" || dir === "notousdc") {
          const side = dir === "yestousdc" ? "yes" : "no";
          push({ kind: "sell", side, action: action(side), usdc: usdcOut(), shares: amountIn });
        }
        // YES<->NO swaps have no ChainEvent kind yet; the web app ignores them too.
        break;
      }
      case "redeemPair":
        // Burns `amount` of each side and pays 1 mUSDC per pair.
        push({ kind: "redeem", usdc: usdcOut(), shares: Number(raw(d.data.amount)) });
        break;
      case "claimBet":
        push({ kind: "claim", usdc: usdcOut() });
        break;
      case "claimWinnings": {
        // Burns both sides whatever `amount` says; the side is the one that paid.
        const side = take.winner;
        const burned = side ? -delta(signer, side === "yes" ? take.yesMint : take.noMint) : 0n;
        push({ kind: "claim", side, action: side ? action(side) : null, usdc: usdcOut(), shares: Number(burned > 0n ? burned : 0n) });
        break;
      }
      case "refundBet":
        push({ kind: "refund", usdc: usdcOut() });
        break;
      case "launchBetVault":
        // accounts: payer, bet_vault, market, ...
        if (pix.accounts[2]) onLaunch?.(pix.accounts[2].toBase58());
        push({ kind: "launch", wallet: null });
        break;
      case "resolveBetVault": {
        const side = lower(d.data.winningSide) as "yes" | "no";
        push({ kind: "resolve", wallet: null, side, action: action(side), yesPrice: side === "yes" ? 1 : 0 });
        break;
      }
      case "voidBetVault":
        push({ kind: "void", wallet: null });
        break;
    }
  });
  // Guard the contract: amounts are never negative, whatever an odd transaction did to balances.
  for (const e of out) {
    e.usdc = Math.max(0, e.usdc);
    e.shares = Math.max(0, e.shares);
  }
  return out;
}
