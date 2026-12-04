"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { explorer } from "@/lib/chain";
import { shortAddr, signed } from "@/lib/format";
import { creatorBoard, traderBoard, type TraderRow } from "@/lib/leaderboard";
import { useTakes } from "@/lib/use-takes";
import { useWallet } from "@/lib/wallet";

export function Leaderboard() {
  const { takes } = useTakes();
  const { publicKey } = useWallet();
  const [tab, setTab] = useState<"creators" | "traders">("creators");
  const [traders, setTraders] = useState<TraderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const settledKey = takes?.filter((t) => t.vault.settled || t.vault.voided || t.phase === "refunded").map((t) => t.id).join(",");
  useEffect(() => {
    if (!takes || tab !== "traders") return;
    let live = true;
    traderBoard(takes)
      .then((r) => live && (setTraders(r), setError(null)))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [settledKey, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const creators = takes ? creatorBoard(takes) : null;
  const me = publicKey?.toBase58();

  return (
    <div>
      <div className="flex gap-2">
        {(["creators", "traders"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full border px-3 py-1.5 text-xs ${tab === t ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`}
          >
            {t === "creators" ? "Creators" : "Traders"}
          </button>
        ))}
      </div>

      {tab === "creators" ? (
        <Table
          head={["#", "Creator", "Called", "Hit rate", "Markets", "Volume on them"]}
          rows={
            creators?.map((c, i) => [
              <span key="i" className="text-paper-3">{i + 1}</span>,
              <Link key="h" href={`/creator/${c.handle}`} className="text-paper hover:underline">@{c.handle}</Link>,
              <span key="c">
                <span className="text-back">{c.called}</span>
                <span className="text-paper-3"> / {c.settled}</span>
              </span>,
              c.settled ? `${Math.round((c.called / c.settled) * 100)}%` : "n/a",
              String(c.listed),
              `${Math.round(c.volume).toLocaleString("en-US")} mUSDC`,
            ]) ?? null
          }
          note="Only the calls listed here. This is not a measure of a creator's overall record."
        />
      ) : (
        <Table
          head={["#", "Trader", "P&L", "Markets", "Won", "Volume"]}
          rows={
            error && !traders
              ? []
              : (traders?.map((r, i) => [
                  <span key="i" className="text-paper-3">{i + 1}</span>,
                  <a key="o" href={explorer("address", r.owner)} target="_blank" rel="noreferrer" className="text-paper hover:underline">
                    {shortAddr(r.owner)}
                    {r.owner === me && <span className="label ml-2 text-back">you</span>}
                  </a>,
                  <span key="p" className={r.pnl >= 0 ? "text-up" : "text-down"}>{signed(r.pnl)}</span>,
                  String(r.markets),
                  String(r.won),
                  r.staked.toFixed(2),
                ]) ?? null)
          }
          note={error ? `Could not read market history: ${error}` : "Realised P&L in mUSDC on finished markets, from each market's on-chain transactions. Open markets are not counted until they resolve."}
        />
      )}
    </div>
  );
}

function Table({ head, rows, note }: { head: string[]; rows: React.ReactNode[][] | null; note: string }) {
  return (
    <div className="mt-6">
      <div className="overflow-x-auto">
        <table className="num w-full min-w-[560px] text-sm">
          <thead>
            <tr className="label border-b border-rule text-left">
              {head.map((h, i) => (
                <th key={h} className={`py-2 font-normal ${i > 1 ? "text-right" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {!rows ? (
              <tr><td colSpan={head.length} className="label py-6">Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={head.length} className="py-6 text-paper-2">Nobody here yet.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className={`py-3 ${j > 1 ? "text-right" : ""} ${j === 0 ? "w-10" : ""}`}>{c}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-paper-3">{note}</p>
    </div>
  );
}
