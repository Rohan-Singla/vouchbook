"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Major } from "@/app/api/majors/route";
import { COIN_COLOR } from "@/lib/palette";
import { SparkSvg } from "./sparkline-svg";

const big = (n: number) => (n >= 1e12 ? `$${(n / 1e12).toFixed(2)}T` : `$${(n / 1e9).toFixed(1)}B`);
const price = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 })}`;

function useMajors() {
  const [majors, setMajors] = useState<Major[] | null>(null);
  const [fng, setFng] = useState<[number, number, string][] | null>(null);
  useEffect(() => {
    const load = () => {
      fetch("/api/majors")
        .then((r) => (r.ok ? r.json() : { majors: [] }))
        .then((b) => setMajors(b.majors))
        .catch(() => setMajors([]));
    };
    load();
    fetch("/api/fng")
      .then((r) => (r.ok ? r.json() : { points: [] }))
      .then((b) => setFng(b.points))
      .catch(() => setFng([]));
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  return { majors, fng };
}

/**
 * The big coins first: BTC leads, then ETH, SOL and the market's mood. Each tile is a filter for
 * that coin's markets, and says plainly when there are none yet.
 */
export function MajorsStrip({ counts, selected, onSelect }: { counts: Map<string, number>; selected: string | null; onSelect: (k: string | null) => void }) {
  const { majors, fng } = useMajors();
  const order = ["BTC", "ETH", "SOL"];
  const tiles = order.map((s) => majors?.find((m) => m.symbol === s) ?? null);
  const lastFng = fng?.length ? fng[fng.length - 1] : null;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {tiles.map((m, i) => (
        <Tile
          key={order[i]}
          sym={order[i]}
          hero={i === 0}
          count={counts.get(order[i]) ?? 0}
          selected={selected === order[i]}
          onSelect={onSelect}
          head={
            <>
              {m?.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.image} alt="" width={i === 0 ? 28 : 20} height={i === 0 ? 28 : 20} className="rounded-full" />
              )}
              <span className={i === 0 ? "text-lg font-medium" : "text-sm font-medium"}>{m?.name ?? order[i]}</span>
              <span className="num text-xs text-paper-3">{order[i]}</span>
            </>
          }
          value={m ? price(m.priceUsd) : "…"}
          sub={
            m && (
              <>
                <span className={m.change24h !== null && m.change24h >= 0 ? "text-up" : "text-down"}>
                  {m.change24h === null ? "n/a" : `${m.change24h >= 0 ? "+" : ""}${m.change24h.toFixed(2)}%`}
                </span>{" "}
                24h{i === 0 && <span className="text-paper-3"> · market cap {big(m.marketCap)}</span>}
              </>
            )
          }
          spark={m?.spark ?? []}
          sparkNote="7 days"
        />
      ))}
      <Tile
        sym="Fear & Greed"
        count={counts.get("Fear & Greed") ?? 0}
        selected={selected === "Fear & Greed"}
        onSelect={onSelect}
        head={<span className="text-sm font-medium">Fear &amp; Greed</span>}
        value={lastFng ? String(lastFng[1]) : "…"}
        sub={lastFng && <span className={lastFng[1] >= 50 ? "text-up" : "text-down"}>{lastFng[2].replace(/_/g, " ")}</span>}
        spark={fng?.map((p) => p[1]) ?? []}
        sparkNote="30 days"
      />
    </div>
  );
}

function Tile({
  sym,
  hero = false,
  count,
  selected,
  onSelect,
  head,
  value,
  sub,
  spark,
  sparkNote,
}: {
  sym: string;
  hero?: boolean;
  count: number;
  selected: boolean;
  onSelect: (k: string | null) => void;
  head: React.ReactNode;
  value: string;
  sub: React.ReactNode;
  spark: number[];
  sparkNote: string;
}) {
  const color = COIN_COLOR[sym];
  return (
    <div
      className={`relative flex flex-col overflow-hidden rounded-[8px] border bg-ink-2 transition-colors duration-150 ${hero ? "col-span-2" : ""} ${
        selected ? "" : "border-rule hover:border-paper-3"
      }`}
      style={selected ? { borderColor: color } : undefined}
    >
      <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: color }} aria-hidden />
      <button onClick={() => onSelect(selected ? null : sym)} className="flex flex-1 flex-col p-4 pb-0 text-left" aria-pressed={selected}>
        <span className="flex items-center gap-2">{head}</span>
        <span className="mt-3 flex items-baseline justify-between gap-3">
          <span className={`num leading-none text-paper ${hero ? "text-4xl" : "text-2xl"}`}>{value}</span>
        </span>
        <span className="num mt-1.5 text-xs text-paper-2">{sub}</span>
        <span className="mt-3 -mx-4 block">
          <SparkSvg values={spark} color={color} height={hero ? 64 : 40} />
        </span>
      </button>
      <div className="flex items-center justify-between gap-2 border-t border-rule px-4 py-2 text-xs">
        {count > 0 ? (
          <button onClick={() => onSelect(selected ? null : sym)} className="text-paper-2 hover:text-paper">
            <span className="num" style={{ color }}>{count}</span> market{count === 1 ? "" : "s"}
            {selected ? " · showing" : ""}
          </button>
        ) : (
          <span className="text-paper-3">No markets yet</span>
        )}
        {count === 0 ? (
          <Link href="/create" className="text-paper-2 underline underline-offset-2 hover:text-paper">
            Create one
          </Link>
        ) : (
          <span className="label">{sparkNote}</span>
        )}
      </div>
    </div>
  );
}
