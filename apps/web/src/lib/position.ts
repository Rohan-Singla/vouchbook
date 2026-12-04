"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { BetPositionAccount } from "@pm-amm/sdk";
import { ammReader, connection, scanConnection } from "./chain";
import type { Take } from "./takes";

export interface Position {
  /** Stake committed during the challenge, mUSDC. */
  backStake: number;
  fadeStake: number;
  hasBetPosition: boolean;
  /** Outcome tokens bought on the live market (1 token pays 1 mUSDC if right). */
  backShares: number;
  fadeShares: number;
}

/**
 * Positions on many takes in 2 RPC calls: all bet positions in one getMultipleAccounts, all
 * YES/NO token accounts in another (chunked at 100, the RPC limit).
 */
export async function fetchPositions(takes: Take[], owner: PublicKey): Promise<Map<number, Position>> {
  const amm = ammReader();
  const bps = (await amm.program.account.betPosition.fetchMultiple(
    takes.map((t) => amm.betPosition(t.betVault, owner)),
  )) as (BetPositionAccount | null)[];

  const atas = takes.flatMap((t) =>
    t.market ? [getAssociatedTokenAddressSync(t.market.yesMint, owner), getAssociatedTokenAddressSync(t.market.noMint, owner)] : [],
  );
  const balances = new Map<string, number>();
  for (let i = 0; i < atas.length; i += 100) {
    const chunk = atas.slice(i, i + 100);
    const infos = await connection().getMultipleParsedAccounts(chunk);
    infos.value.forEach((info, j) => {
      const parsed = info?.data && "parsed" in info.data ? info.data.parsed : null;
      balances.set(chunk[j].toBase58(), Number(parsed?.info?.tokenAmount?.uiAmount ?? 0));
    });
  }

  const out = new Map<number, Position>();
  takes.forEach((take, i) => {
    const bp = bps[i];
    const yesStake = bp ? bp.yesAmount.toNumber() / 1e6 : 0;
    const noStake = bp ? bp.noAmount.toNumber() / 1e6 : 0;
    const bal = (mint?: PublicKey) => (mint ? (balances.get(getAssociatedTokenAddressSync(mint, owner).toBase58()) ?? 0) : 0);
    const yesShares = bal(take.market?.yesMint);
    const noShares = bal(take.market?.noMint);
    const backIsYes = take.creatorSide === "yes";
    out.set(take.id, {
      backStake: backIsYes ? yesStake : noStake,
      fadeStake: backIsYes ? noStake : yesStake,
      hasBetPosition: bp !== null,
      backShares: backIsYes ? yesShares : noShares,
      fadeShares: backIsYes ? noShares : yesShares,
    });
  });
  return out;
}

export async function fetchPosition(take: Take, owner: PublicKey): Promise<Position> {
  return (await fetchPositions([take], owner)).get(take.id)!;
}

export function usePosition(take: Take | undefined, owner: PublicKey | null) {
  const [pos, setPos] = useState<Position | null>(null);
  // Only the latest wallet's read may land: switching or disconnecting must not show a previous
  // wallet's stake (and its claim button).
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
  }, [take?.id, take?.market?.yesMint.toBase58(), owner?.toBase58()]); // eslint-disable-line react-hooks/exhaustive-deps
  // Polled, so one failed read (a public RPC 429) does not hide the claim buttons until a reload.
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15_000);
    return () => clearInterval(t);
  }, [refresh]);
  return { pos, refresh };
}

/** Everyone who took a side during the challenge, largest stake first. */
export async function fetchChallengers(take: Take) {
  // getProgramAccounts: sent to the public RPC, since free tiers of hosted RPCs refuse it.
  const amm = ammReader();
  const raw = await scanConnection().getProgramAccounts(amm.programId, {
    filters: [{ memcmp: { offset: 8, bytes: take.betVault.toBase58() } }],
  });
  const rows = raw.flatMap(({ account }) => {
    try {
      return [{ account: amm.program.coder.accounts.decode("betPosition", account.data) as BetPositionAccount }];
    } catch {
      return [];
    }
  });
  const backIsYes = take.creatorSide === "yes";
  return rows
    .map(({ account: a }) => {
      const yes = a.yesAmount.toNumber() / 1e6;
      const no = a.noAmount.toNumber() / 1e6;
      return { owner: a.owner, back: backIsYes ? yes : no, fade: backIsYes ? no : yes };
    })
    .sort((x, y) => y.back + y.fade - (x.back + x.fade));
}
