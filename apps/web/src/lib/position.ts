"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BorshCoder } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import { VOUCH_EXCHANGE_PROGRAM_ID, exchangePdas, vouchExchangeIdl } from "@backtake/shared";
import { connection, scanConnection } from "./chain";
import type { Take } from "./takes";

export interface Position {
  /** Bought in the opening auction (the pre-market), valued at its clearing price, mUSDC. */
  backStake: number;
  fadeStake: number;
  /** Holds a position account on this market (it can be claimed or cleared). */
  hasBetPosition: boolean;
  /** Shares held now, auction fills included (1 share pays 1 mUSDC if right). */
  backShares: number;
  fadeShares: number;
}

const coder = new BorshCoder(vouchExchangeIdl as never);
type RawPosition = { market: PublicKey; owner: PublicKey; yes: { toString(): string }; no: { toString(): string }; auction_yes: { toString(): string }; auction_no: { toString(): string } };
const decode = (data: Buffer) => coder.accounts.decode("Position", data) as RawPosition;
const units = (v: { toString(): string }) => Number(v.toString()) / 1e6;

function toPosition(take: Take, p: RawPosition | null): Position {
  const yes = p ? units(p.yes) : 0;
  const no = p ? units(p.no) : 0;
  const clearing = take.book.clearingYesPrice ?? 0.5;
  const ay = p ? units(p.auction_yes) * clearing : 0;
  const an = p ? units(p.auction_no) * (1 - clearing) : 0;
  const backIsYes = take.creatorSide === "yes";
  return {
    backStake: backIsYes ? ay : an,
    fadeStake: backIsYes ? an : ay,
    hasBetPosition: p !== null && yes + no > 0,
    backShares: backIsYes ? yes : no,
    fadeShares: backIsYes ? no : yes,
  };
}

/** Positions on many takes in one getMultipleAccounts call per 100. */
export async function fetchPositions(takes: Take[], owner: PublicKey): Promise<Map<number, Position>> {
  const keys = takes.map((t) => exchangePdas.position(t.book.market, owner));
  const out = new Map<number, Position>();
  for (let i = 0; i < keys.length; i += 100) {
    const infos = await connection().getMultipleAccountsInfo(keys.slice(i, i + 100));
    infos.forEach((info, j) => {
      const take = takes[i + j];
      out.set(take.id, toPosition(take, info ? decode(info.data) : null));
    });
  }
  return out;
}

export async function fetchPosition(take: Take, owner: PublicKey): Promise<Position> {
  return (await fetchPositions([take], owner)).get(take.id)!;
}

export function usePosition(take: Take | undefined, owner: PublicKey | null) {
  const [pos, setPos] = useState<Position | null>(null);
  // Only the latest wallet's read may land: switching or disconnecting must not show a previous
  // wallet's position (and its claim button).
  const current = useRef<string | null>(null);
  useEffect(() => {
    current.current = take && owner ? `${take.id}:${owner.toBase58()}` : null;
    setPos(null);
  }, [take?.id, owner?.toBase58()]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = useCallback(async () => {
    if (!take || !owner) return;
    const key = `${take.id}:${owner.toBase58()}`;
    try {
      const p = await fetchPosition(take, owner);
      if (current.current === key) setPos(p);
    } catch {
      // Keep the last good read; the poll below retries.
    }
  }, [take?.id, owner?.toBase58()]); // eslint-disable-line react-hooks/exhaustive-deps
  // Polled, so one failed read (a public RPC 429) does not hide the claim buttons until a reload.
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15_000);
    return () => clearInterval(t);
  }, [refresh]);
  return { pos, refresh };
}

/** Everyone who filled in the opening auction, largest first. */
export async function fetchChallengers(take: Take) {
  // getProgramAccounts: sent to the public RPC, since free tiers of hosted RPCs refuse it.
  const raw = await scanConnection().getProgramAccounts(VOUCH_EXCHANGE_PROGRAM_ID, {
    filters: [{ memcmp: { offset: 8, bytes: take.book.market.toBase58() } }],
  });
  const rows = raw.flatMap(({ account }) => {
    try {
      return [decode(account.data)];
    } catch {
      return [];
    }
  });
  return rows
    .map((p) => {
      const pos = toPosition(take, p);
      return { owner: p.owner, back: pos.backStake, fade: pos.fadeStake };
    })
    .filter((r) => r.back + r.fade > 0)
    .sort((x, y) => y.back + y.fade - (x.back + x.fade));
}
