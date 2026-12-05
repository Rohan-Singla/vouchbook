"use client";
import { usesPool } from "@backtake/shared";
import { usePool } from "@/lib/pool";
import type { Take } from "@/lib/takes";

/** Token logo from CoinGecko, or the ticker's first letter while it loads or if there is none. */
export function AssetBadge({ take, size = 36 }: { take: Take; size?: number }) {
  // Fear & Greed and Outperforms markets have no pool to take a logo from.
  const pool = usePool(take.network, usesPool(take.kind) ? take.pool : "");
  return (
    <span
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-[6px] bg-ink-3 font-mono text-xs text-paper-2"
      style={{ width: size, height: size }}
      aria-hidden
    >
      {take.asset.slice(0, 1)}
      {pool?.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={pool.imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
      )}
    </span>
  );
}
