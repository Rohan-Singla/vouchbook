"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { claimAll, claimsFor, type Claim } from "@/lib/claims";
import { musdc } from "@/lib/format";
import { fetchPositions } from "@/lib/position";
import { fetchTakes } from "@/lib/takes";
import { exchangeProgram } from "@/lib/exchange";
import { useWallet } from "@/lib/wallet";

const EVERY_MS = 60_000;
const CLOSED = ["resolved", "refunded", "cancelled", "void"];

/**
 * The built-in wallet signs without a prompt, so its winnings and refunds are collected in the
 * background once a minute while the site is open. A browser wallet would ask for every claim,
 * so it gets the Claim all button on the portfolio instead. A claim that fails is tried again at
 * most three times.
 */
export function AutoClaim() {
  const wallet = useWallet();
  const [toast, setToast] = useState<{ paid: number; markets: number[] } | null>(null);
  const tries = useRef(new Map<string, number>());
  const running = useRef(false);
  const owner = wallet.kind === "embedded" && wallet.status === "ready" ? wallet.publicKey : null;
  const client = exchangeProgram(wallet);

  useEffect(() => {
    if (!owner || !client) return;
    let live = true;
    const run = async () => {
      if (running.current || document.visibilityState !== "visible") return;
      running.current = true;
      try {
        const closed = (await fetchTakes()).filter((t) => CLOSED.includes(t.phase));
        if (!closed.length) return;
        const positions = await fetchPositions(closed, owner);
        const due: Claim[] = closed
          .flatMap((t) => claimsFor(t, positions.get(t.id)!, owner))
          .filter((c) => (tries.current.get(`${c.take.id}:${c.kind}`) ?? 0) < 3);
        if (!due.length) return;
        const markets: number[] = [];
        const { paid } = await claimAll(client, owner, due, (c, ok) => {
          const k = `${c.take.id}:${c.kind}`;
          tries.current.set(k, (tries.current.get(k) ?? 0) + (ok ? 3 : 1));
          if (ok && !markets.includes(c.take.id)) markets.push(c.take.id);
        });
        if (live && markets.length) {
          setToast({ paid, markets });
          wallet.refresh();
        }
      } catch {
        // RPC hiccup: the next run tries again.
      } finally {
        running.current = false;
      }
    };
    const first = setTimeout(run, 5_000);
    const t = setInterval(run, EVERY_MS);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(t);
    };
  }, [owner?.toBase58(), client]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8_000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;
  return (
    <div role="status" className="card fixed bottom-4 right-4 z-30 max-w-xs p-4 shadow-lg">
      <p className="text-sm text-paper">
        Collected <span className="num text-up">{musdc(toast.paid)}</span> into your wallet
      </p>
      <p className="mt-1 text-xs text-paper-3">
        From market{toast.markets.length > 1 ? "s" : ""}{" "}
        {toast.markets.map((id, i) => (
          <span key={id}>
            {i > 0 && ", "}
            <Link href={`/take/${id}`} className="underline underline-offset-2">
              #{id}
            </Link>
          </span>
        ))}
        . The built-in wallet claims winnings and refunds for you.
      </p>
    </div>
  );
}
