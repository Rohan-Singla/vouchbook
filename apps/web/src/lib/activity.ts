"use client";
import { useEffect, useRef, useState } from "react";
import type { ParsedTransactionWithMeta, PartiallyDecodedInstruction } from "@solana/web3.js";
import { USDC_MINT } from "@backtake/shared";
import { ammReader, connection } from "./chain";
import type { Take } from "./takes";

export type ActivityKind = "order" | "buy" | "sell" | "claim" | "refund" | "launch" | "resolve";

/** One thing that happened on a market, decoded from its pm-AMM transactions. */
export interface Activity {
  sig: string;
  ts: number;
  kind: ActivityKind;
  /** Who did it; null for the keeper's launch and resolve. */
  wallet: string | null;
  /** Back = the creator's side. Null when it has no side (claims, refunds). */
  action: "back" | "fade" | null;
  /** mUSDC paid in (order, buy) or out (sell, claim, refund). */
  usdc: number;
  /** Shares bought or sold. */
  shares: number;
}

const FEE = 0.02;
const cache = new Map<string, Activity[]>();

/**
 * Every pre-market order, trade, claim and refund on a take, newest first. Reads the signatures of
 * its bet vault and its pm-AMM market and decodes each instruction with the pm-AMM IDL; amounts
 * come from the signer's token balance changes, so fees are included. Parsed transactions are
 * cached by signature, so polling only fetches new ones.
 */
export async function fetchActivity(take: Take): Promise<Activity[]> {
  const conn = connection();
  const addrs = [take.betVault, ...(take.vault.launched ? [take.vault.market] : [])];
  const sigLists = await Promise.all(addrs.map((a) => conn.getSignaturesForAddress(a, { limit: 200 })));
  const sigs = [...new Set(sigLists.flat().filter((s) => !s.err).map((s) => s.signature))];

  const fresh = sigs.filter((s) => !cache.has(s));
  for (let i = 0; i < fresh.length; i += 20) {
    const chunk = fresh.slice(i, i + 20);
    const txs = await conn.getParsedTransactions(chunk, { maxSupportedTransactionVersion: 0 });
    txs.forEach((tx, j) => cache.set(chunk[j], tx ? decode(tx, chunk[j], take) : []));
  }

  return sigs.flatMap((s) => cache.get(s) ?? []).sort((a, b) => b.ts - a.ts);
}

type Decoded = { name: string; data: Record<string, unknown> };
/** Anchor's Borsh instruction coder; its public interface type leaves decode out. */
type Decoder = { decode(data: string, encoding: "base58"): Decoded | null };

function decode(tx: ParsedTransactionWithMeta, sig: string, take: Take): Activity[] {
  const amm = ammReader();
  const meta = tx.meta;
  if (!meta) return [];
  const ts = tx.blockTime ?? 0;
  const mints = {
    usdc: USDC_MINT.toBase58(),
    yes: take.market?.yesMint.toBase58(),
    no: take.market?.noMint.toBase58(),
  };
  const delta = (owner: string, mint?: string) => {
    if (!mint) return 0;
    const amt = (list: typeof meta.preTokenBalances) => Number(list?.find((b) => b.owner === owner && b.mint === mint)?.uiTokenAmount.uiAmount ?? 0);
    return amt(meta.postTokenBalances) - amt(meta.preTokenBalances);
  };
  const sideToAction = (side: "yes" | "no") => (side === take.creatorSide ? "back" : "fade");

  const out: Activity[] = [];
  for (const raw of tx.transaction.message.instructions) {
    if (!raw.programId.equals(amm.programId) || !("data" in raw)) continue;
    const ix = raw as PartiallyDecodedInstruction;
    let decoded: Decoded | null = null;
    try {
      decoded = (amm.program.coder.instruction as unknown as Decoder).decode(ix.data, "base58");
    } catch {
      continue;
    }
    if (!decoded) continue;
    const signer = ix.accounts[0]?.toBase58() ?? null;
    const usdc = signer ? delta(signer, mints.usdc) : 0;
    const name = decoded.name.replace(/_([a-z])/g, (_: string, c: string) => c.toUpperCase());
    const base = { sig, ts, wallet: signer };

    if (name === "betCommit") {
      const side = Object.keys(decoded.data.side as object)[0].toLowerCase() as "yes" | "no";
      out.push({ ...base, kind: "order", action: sideToAction(side), usdc: Number(decoded.data.amount) / 1e6, shares: 0 });
    } else if (name === "swap") {
      const dir = Object.keys(decoded.data.direction as object)[0].toLowerCase();
      const yes = signer ? delta(signer, mints.yes) : 0;
      const no = signer ? delta(signer, mints.no) : 0;
      if (dir === "usdctoyes" || dir === "usdctono") {
        const side = dir === "usdctoyes" ? "yes" : "no";
        out.push({ ...base, kind: "buy", action: sideToAction(side), usdc: -usdc, shares: side === "yes" ? yes : no });
      } else if (dir === "yestousdc" || dir === "notousdc") {
        const side = dir === "yestousdc" ? "yes" : "no";
        out.push({ ...base, kind: "sell", action: sideToAction(side), usdc, shares: -(side === "yes" ? yes : no) });
      }
    } else if (name === "claimBet" || name === "claimWinnings") {
      out.push({ ...base, kind: "claim", action: null, usdc, shares: 0 });
    } else if (name === "refundBet") {
      out.push({ ...base, kind: "refund", action: null, usdc, shares: 0 });
    } else if (name === "launchBetVault") {
      out.push({ ...base, wallet: null, kind: "launch", action: null, usdc: 0, shares: 0 });
    } else if (name === "resolveBetVault") {
      const side = Object.keys(decoded.data.winningSide as object)[0].toLowerCase() as "yes" | "no";
      out.push({ ...base, wallet: null, kind: "resolve", action: sideToAction(side), usdc: 0, shares: 0 });
    }
  }
  return out;
}

/** Activity for a take, refreshed every 20 seconds while the tab is visible. */
export function useActivity(take: Take) {
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [error, setError] = useState(false);
  const id = useRef(take.id);
  useEffect(() => {
    id.current = take.id;
    setRows(null);
    let live = true;
    const run = async () => {
      try {
        const r = await fetchActivity(take);
        if (live && id.current === take.id) {
          setRows(r);
          setError(false);
        }
      } catch {
        if (live) setError(true);
      }
    };
    run();
    const t = setInterval(() => document.visibilityState === "visible" && run(), 20_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [take.id, take.vault.launched]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows, error };
}

/**
 * The chance the creator is right over time, oldest first: the order split during the pre-market,
 * then each trade's execution price (its fee taken out) on the live market, then the current odds.
 */
export function chanceSeries(take: Take, rows: Activity[], now: number, current: number | null): { ts: number; p: number }[] {
  const pts: { ts: number; p: number }[] = [];
  let back = 0;
  let fade = 0;
  for (const r of [...rows].sort((a, b) => a.ts - b.ts)) {
    if (r.kind === "order") {
      if (r.action === "back") back += r.usdc;
      else fade += r.usdc;
      pts.push({ ts: r.ts, p: back / (back + fade) });
    } else if ((r.kind === "buy" || r.kind === "sell") && r.shares > 0 && r.usdc > 0) {
      const price = r.kind === "buy" ? (r.usdc * (1 - FEE)) / r.shares : r.usdc / (1 - FEE) / r.shares;
      const sideP = Math.min(0.99, Math.max(0.01, price));
      pts.push({ ts: r.ts, p: r.action === "back" ? sideP : 1 - sideP });
    }
  }
  const resolved = rows.find((r) => r.kind === "resolve");
  if (resolved) pts.push({ ts: resolved.ts, p: resolved.action === "back" ? 1 : 0 });
  else if (current !== null && take.phase !== "resolved") pts.push({ ts: Math.min(now, take.tradingEndTs), p: current });
  return pts;
}
