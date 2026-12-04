"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTakes } from "@/lib/use-takes";
import { useWallet } from "@/lib/wallet";
import { fetchPositions, type Position } from "@/lib/position";
import type { Take } from "@/lib/takes";
import { musdc, usd } from "@/lib/format";
import { PhaseLine } from "./phase";

export function MyPositions() {
  const { takes } = useTakes();
  const { publicKey, exportKey } = useWallet();
  const [rows, setRows] = useState<{ take: Take; pos: Position }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState(false);

  const ids = takes?.map((t) => `${t.id}:${t.vault.commitCount}:${t.vault.launched}`).join(",");
  useEffect(() => {
    if (!takes || !publicKey) return;
    fetchPositions(takes, publicKey)
      .then((byId) => {
        setError(null);
        setRows(
          takes
            .map((take) => ({ take, pos: byId.get(take.id)! }))
            .filter(({ pos }) => pos.backStake + pos.fadeStake + pos.backShares + pos.fadeShares > 0),
        );
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [ids, publicKey, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mt-10">
      {error && !rows ? (
        <p className="num text-sm text-fade">
          Could not load positions: {error}.{" "}
          <button onClick={() => setAttempt((n) => n + 1)} className="underline underline-offset-2">
            Retry
          </button>
        </p>
      ) : !rows ? (
        <p className="label">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-paper-2">
          Nothing yet. <Link href="/" className="underline decoration-paper-3 underline-offset-2">Find a take</Link> to back or fade.
        </p>
      ) : (
        <ul className="divide-y divide-rule border-y border-rule">
          {rows.map(({ take, pos }) => {
            const outcome = take.resolution?.outcome;
            const backWon = outcome ? outcome === take.creatorSide : null;
            return (
              <li key={take.id}>
                <Link href={`/take/${take.id}`} className="grid gap-3 py-5 hover:bg-ink-2 md:grid-cols-12 md:px-3">
                  <div className="md:col-span-6">
                    <p className="font-serif text-2xl italic">“{take.quote || `${take.asset} above ${usd(take.threshold)}.`}”</p>
                    <p className="label mt-1">@{take.handle}</p>
                  </div>
                  <div className="num space-y-1 text-xs md:col-span-3">
                    {pos.backStake > 0 && <p className="text-back">backed {musdc(pos.backStake)}</p>}
                    {pos.fadeStake > 0 && <p className="text-fade">faded {musdc(pos.fadeStake)}</p>}
                    {pos.backShares > 0 && <p className="text-back">{pos.backShares.toFixed(2)} back shares</p>}
                    {pos.fadeShares > 0 && <p className="text-fade">{pos.fadeShares.toFixed(2)} fade shares</p>}
                  </div>
                  <div className="md:col-span-3 md:text-right">
                    {backWon === null ? (
                      <PhaseLine take={take} />
                    ) : (
                      <p className={`num text-sm ${(backWon ? pos.backStake + pos.backShares : pos.fadeStake + pos.fadeShares) > 0 ? "text-back" : "text-paper-3"}`}>
                        {(backWon ? pos.backStake + pos.backShares : pos.fadeStake + pos.fadeShares) > 0 ? "You won. Claim on the take." : "Settled against you."}
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-16 max-w-xl">
        <h2 className="label border-b border-rule pb-3">This wallet</h2>
        <p className="mt-4 text-sm leading-relaxed text-paper-2">
          A devnet wallet created in this browser and funded with play money. Its key lives in local storage. Export it to use the
          same wallet elsewhere or import it into Phantom.
        </p>
        <p className="num mt-3 break-all text-xs text-paper-3">{publicKey?.toBase58()}</p>
        <button
          onClick={() => setShown((s) => !s)}
          className="mt-4 rounded-[2px] border border-rule px-3 py-2 text-xs text-paper-2 hover:border-paper-3"
        >
          {shown ? "Hide secret key" : "Show secret key"}
        </button>
        {shown && <p className="num mt-3 break-all rounded-[2px] bg-ink-2 p-3 text-xs text-paper-2">{exportKey()}</p>}
      </section>
    </div>
  );
}
