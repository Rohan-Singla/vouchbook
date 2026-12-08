"use client";
import { useState } from "react";
import { usePush } from "@/lib/push";
import { useWallet } from "@/lib/wallet";

/** Wallet menu switch for browser notifications about this wallet's markets. */
export function NotifyToggle() {
  const w = useWallet();
  const addr = w.publicKey?.toBase58() ?? null;
  const push = usePush(addr);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!addr || push.state === "unsupported") return null;
  const on = push.state === "on";
  return (
    <div className="mt-3">
      <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-paper-2">
        <span>Notify me in this browser</span>
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={busy || push.state === "denied"}
          onChange={async () => {
            setBusy(true);
            setError(null);
            try {
              if (on) await push.disable();
              else await push.enable();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
          className="h-4 w-4 accent-[var(--color-back)]"
        />
      </label>
      <p className="mt-1 text-[11px] leading-relaxed text-paper-3">
        {push.state === "denied"
          ? "Blocked in your browser settings for this site."
          : "When your markets resolve, when someone bets against you, and when traders you follow place a bet."}
      </p>
      {error && <p className="mt-1 text-xs text-fade">{error}</p>}
    </div>
  );
}
