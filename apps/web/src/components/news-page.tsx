"use client";
import { useEffect, useMemo, useState } from "react";
import { useTakes } from "@/lib/use-takes";
import { NewsList, useNews } from "./news-list";

/** All crypto headlines, or one token's, for every token that has a market here. */
export function NewsPage() {
  const { takes } = useTakes();
  const [coins, setCoins] = useState<{ symbol: string; id: string }[]>([]);
  const [coin, setCoin] = useState<string | null>(null);
  const { rows, error } = useNews(coin);

  const pools = useMemo(() => [...new Map((takes ?? []).map((t) => [t.pool, t])).values()], [takes]);
  useEffect(() => {
    let live = true;
    Promise.all(
      pools.map((t) =>
        fetch(`/api/pool?network=${t.network}&pool=${t.pool}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((p) => (p?.coinId ? { symbol: t.asset, id: p.coinId as string } : null))
          .catch(() => null),
      ),
    ).then((all) => {
      if (!live) return;
      const seen = new Map<string, { symbol: string; id: string }>();
      for (const c of all) if (c && !seen.has(c.id)) seen.set(c.id, c);
      setCoins([...seen.values()].sort((a, b) => a.symbol.localeCompare(b.symbol)));
    });
    return () => {
      live = false;
    };
  }, [pools]);

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {[{ symbol: "All crypto", id: null as string | null }, ...coins].map((c) => (
          <button
            key={c.id ?? "all"}
            onClick={() => setCoin(c.id)}
            className={`rounded-full border px-3 py-1.5 text-xs ${coin === c.id ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`}
          >
            {c.symbol}
          </button>
        ))}
      </div>
      <div className="mt-6 max-w-3xl">
        <NewsList rows={rows} error={error} />
      </div>
      <p className="label mt-6">Headlines from the CoinGecko API news feed. Links go to the publisher.</p>
    </div>
  );
}
