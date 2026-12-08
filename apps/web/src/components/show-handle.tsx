"use client";
import { useState } from "react";
import { useWallet as useAdapter } from "@solana/wallet-adapter-react";
import { traderNameMessage } from "@backtake/shared";
import { reloadTraderNames, useTraderNames } from "@/lib/trader-names";
import { useWallet } from "@/lib/wallet";
import { useXLogin } from "@/lib/x-login";

/**
 * Wallet menu switch: show the signed-in X handle on this wallet's trades (ticker, leaderboard,
 * market activity) instead of its address. The built-in wallet is proven by the X login itself; a
 * browser wallet signs a one-off message, which sends no transaction.
 */
export function ShowHandle() {
  const w = useWallet();
  const x = useXLogin();
  const adapter = useAdapter();
  const names = useTraderNames();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addr = w.publicKey?.toBase58();
  if (!addr || !w.kind) return null;

  if (!x.handle) {
    if (!x.enabled) return null;
    return (
      <p className="mt-3 text-xs leading-relaxed text-paper-3">
        <button onClick={() => x.login()} className="text-paper underline-offset-2 hover:underline">
          Sign in with X
        </button>{" "}
        to show your handle on your trades instead of this address.
      </p>
    );
  }

  const shown = names[addr];
  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { wallet: addr, show: !shown };
      if (!shown && w.kind === "browser") {
        if (!adapter.signMessage) throw new Error(`${w.walletName ?? "This wallet"} cannot sign messages`);
        const ts = Math.floor(Date.now() / 1000);
        const sig = await adapter.signMessage(new TextEncoder().encode(traderNameMessage(x.handle!, addr, ts)));
        body.ts = ts;
        body.signature = btoa(String.fromCharCode(...sig));
      }
      const res = await fetch("/api/trader-names", {
        method: "POST",
        headers: { "content-type": "application/json", ...(await x.authHeaders()) },
        body: JSON.stringify(body),
      });
      const out = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(out.error ?? `could not save (HTTP ${res.status})`);
      await reloadTraderNames();
    } catch (e) {
      const msg = (e as Error).message;
      setError(/reject|cancel|denied/i.test(msg) ? "Signature cancelled" : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3">
      <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-paper-2">
        <span>
          Show <span className="text-paper">@{shown?.handle ?? x.handle}</span> on my trades
        </span>
        <input type="checkbox" role="switch" checked={!!shown} disabled={busy} onChange={toggle} className="h-4 w-4 accent-[var(--color-back)]" />
      </label>
      <p className="mt-1 text-[11px] leading-relaxed text-paper-3">
        {busy
          ? w.kind === "browser" && !shown
            ? "Approve the message in your wallet. It sends no transaction."
            : "Saving…"
          : shown
            ? "Your handle shows on the ticker, leaderboard and market activity."
            : "Off: people see this wallet's address."}
      </p>
      {error && <p className="mt-1 text-xs text-fade">{error}</p>}
    </div>
  );
}
