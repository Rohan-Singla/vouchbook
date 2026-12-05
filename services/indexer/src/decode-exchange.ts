import { BorshCoder, EventParser } from "@anchor-lang/core";
import type { ParsedTransactionWithMeta } from "@solana/web3.js";
import { BPS, VOUCH_EXCHANGE_PROGRAM_ID, vouchExchangeIdl, type ChainEvent } from "@backtake/shared";

/** What the decoder needs to know about the take a transaction belongs to. */
export interface TakeInfo {
  id: number;
  /** The exchange market account, which every trade and claim touches. */
  vault: string;
  creatorSide: "yes" | "no";
  /** The outcome once resolved, so a redeem can name the side it paid. */
  winner: "yes" | "no" | null;
}

const parser = new EventParser(VOUCH_EXCHANGE_PROGRAM_ID, new BorshCoder(vouchExchangeIdl as never));
const lower = (e: unknown) => Object.keys(e as object)[0].toLowerCase();
const n = (v: unknown) => Number(String(v));
const str = (v: unknown) => String(v);

/**
 * The exchange's events in one transaction as chain events. Each settled match is two events,
 * one per wallet: pre-market (auction) fills are "order", live fills "buy" or "sell". mUSDC is
 * what the wallet paid or received, fee included, so spent and received add up to its balance.
 */
export function decodeExchangeTx(tx: ParsedTransactionWithMeta, sig: string, take: TakeInfo): ChainEvent[] {
  const meta = tx.meta;
  if (!meta || meta.err || !meta.logMessages) return [];
  const action = (side: "yes" | "no") => (side === take.creatorSide ? "back" : "fade");
  const out: ChainEvent[] = [];
  let k = 0;
  const push = (e: Partial<ChainEvent>) =>
    out.push({
      id: `${sig}:e${k++}`,
      signature: sig,
      slot: tx.slot,
      ts: tx.blockTime ?? 0,
      takeId: take.id,
      kind: "order",
      wallet: null,
      side: null,
      action: null,
      usdc: 0,
      shares: 0,
      yesPrice: null,
      ...e,
    });

  // Anchor 1.x names events as declared in Rust (OrderMatched) with snake_case fields.
  for (const ev of parser.parseLogs(meta.logMessages)) {
    const d = ev.data as Record<string, unknown>;
    if (d.market && str(d.market) !== take.vault) continue;
    switch (ev.name) {
      case "OrderMatched": {
        const kind = lower(d.kind) as "normal" | "mint" | "merge";
        const auction = Boolean(d.auction);
        const q = n(d.fill);
        const takerOutcome = lower(d.taker_outcome) as "yes" | "no";
        const makerOutcome = lower(d.maker_outcome) as "yes" | "no";
        const takerSide = lower(d.taker_side) as "buy" | "sell";
        const makerSide = lower(d.maker_side) as "buy" | "sell";
        const yesPrice = takerOutcome === "yes" ? n(d.price_bps) / BPS : 1 - n(d.price_bps) / BPS;
        const x = n(d.taker_notional);
        const fee = n(d.fee);
        // The maker's side of the money: the same notional in a normal trade, the rest of the
        // pair's 1 mUSDC in a mint or merge.
        const makerUsdc = kind === "normal" ? x : q - x;
        const takerUsdc = takerSide === "buy" ? x + fee : x - fee;
        const kindOf = (side: "buy" | "sell") => (auction ? "order" : side);
        push({ kind: kindOf(takerSide), wallet: str(d.taker), side: takerOutcome, action: action(takerOutcome), usdc: takerUsdc, shares: q, yesPrice });
        push({ kind: kindOf(makerSide), wallet: str(d.maker), side: makerOutcome, action: action(makerOutcome), usdc: makerUsdc, shares: q, yesPrice });
        break;
      }
      case "Redeemed": {
        // Every share of the position is cleared; the side is the winner when there is one. A void
        // market pays 0.50 a share, so it cleared twice the payout in shares.
        const side = take.winner;
        push({ kind: "claim", wallet: str(d.owner), side, action: side ? action(side) : null, usdc: n(d.payout) + n(d.bonus), shares: side ? n(d.payout) : 2 * n(d.payout) });
        break;
      }
      case "CreatorFeeClaimed":
        push({ kind: "claim", wallet: str(d.creator), usdc: n(d.amount) });
        break;
      case "MarketOpened":
        push({ kind: "launch" });
        break;
      case "MarketResolved": {
        if (d.void) {
          push({ kind: "void" });
          break;
        }
        const side = lower(d.outcome) as "yes" | "no";
        push({ kind: "resolve", side, action: action(side), yesPrice: side === "yes" ? 1 : 0 });
        break;
      }
    }
  }
  for (const e of out) {
    e.usdc = Math.max(0, e.usdc);
    e.shares = Math.max(0, e.shares);
  }
  return out;
}
