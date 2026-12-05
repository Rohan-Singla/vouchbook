"use client";
import { useEffect, useState } from "react";

export interface PoolInfo {
  name?: string;
  dex?: string;
  priceUsd?: number;
  liquidityUsd?: number;
  volume24hUsd?: number;
  change24h?: number;
  imageUrl?: string | null;
  /** CoinGecko coin id of the pool's base token, e.g. "solana". */
  coinId?: string | null;
}

// Many cards share a pool: one request per pool per page load.
const cache = new Map<string, Promise<PoolInfo | null>>();

export function usePool(network: string, pool: string): PoolInfo | null {
  const [info, setInfo] = useState<PoolInfo | null>(null);
  useEffect(() => {
    // Markets without a pool (Fear & Greed, Outperforms) pass "", and must not keep the last pool's data.
    setInfo(null);
    if (!pool) return;
    const key = `${network}/${pool}`;
    let p = cache.get(key);
    if (!p) {
      p = fetch(`/api/pool?network=${network}&pool=${pool}`)
        .then((r) => (r.ok ? (r.json() as Promise<PoolInfo>) : null))
        .catch(() => null);
      cache.set(key, p);
      p.then((v) => v ?? cache.delete(key));
    }
    let live = true;
    p.then((v) => live && setInfo(v));
    return () => {
      live = false;
    };
  }, [network, pool]);
  return info;
}
