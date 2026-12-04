"use client";
import { useCallback, useEffect, useState } from "react";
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

async function tokenBalance(owner: PublicKey, mint: PublicKey): Promise<number> {
  try {
    const b = await connection().getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner));
    return Number(b.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}

export async function fetchPosition(take: Take, owner: PublicKey): Promise<Position> {
  const amm = ammReader();
  const bp = (await amm.program.account.betPosition.fetchNullable(amm.betPosition(take.betVault, owner))) as BetPositionAccount | null;
  const yesStake = bp ? bp.yesAmount.toNumber() / 1e6 : 0;
  const noStake = bp ? bp.noAmount.toNumber() / 1e6 : 0;
  let yesShares = 0;
  let noShares = 0;
  if (take.market) {
    [yesShares, noShares] = await Promise.all([tokenBalance(owner, take.market.yesMint), tokenBalance(owner, take.market.noMint)]);
  }
  const backIsYes = take.creatorSide === "yes";
  return {
    backStake: backIsYes ? yesStake : noStake,
    fadeStake: backIsYes ? noStake : yesStake,
    hasBetPosition: bp !== null,
    backShares: backIsYes ? yesShares : noShares,
    fadeShares: backIsYes ? noShares : yesShares,
  };
}

export function usePosition(take: Take | undefined, owner: PublicKey | null) {
  const [pos, setPos] = useState<Position | null>(null);
  const refresh = useCallback(async () => {
    if (take && owner) setPos(await fetchPosition(take, owner));
  }, [take?.id, take?.market?.yesMint.toBase58(), owner?.toBase58()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    refresh();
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
