"use client";
import { Info } from "@/components/info";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "@/lib/wallet";
import { shortAddr } from "@/lib/format";
import { useConnectWallet } from "./connect-wallet";
import { ShowHandle } from "./show-handle";

/** Header wallet: "Connect wallet" until one is connected, then balance and address with a menu. */
export function WalletChip() {
  const w = useWallet();
  const connect = useConnectWallet();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // An info bubble is drawn on the page body, outside this menu, but belongs to it.
    const close = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element).closest?.('[role="tooltip"]') && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const addr = w.publicKey?.toBase58();
  const label =
    w.status === "none" ? (
      <span className="text-paper">
        Connect<span className="hidden sm:inline"> wallet</span>
      </span>
    ) : w.status === "error" ? (
      <span className="text-fade">wallet error</span>
    ) : !addr || w.status !== "ready" ? (
      <span className="text-paper-3">setting up wallet…</span>
    ) : (
      <>
        <span className="text-paper">{w.balances ? Math.floor(w.balances.usdc).toLocaleString("en-US") : "0"}</span>
        <span className="text-paper-3">mUSDC</span>
        <span className="hidden text-paper-3 xl:inline">{shortAddr(addr)}</span>
      </>
    );

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => (w.status === "none" ? connect() : setOpen((o) => !o))}
        aria-expanded={open}
        className="num flex items-center gap-2.5 rounded-[3px] border border-rule px-2.5 py-1.5 text-xs text-paper-2 hover:border-paper-3"
      >
        {label}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-72 rounded-[4px] border border-rule bg-ink-2 p-4 text-sm shadow-[0_12px_32px_rgba(0,0,0,0.25)]">
          <p className="label">{w.kind === "browser" ? `${w.walletName} · devnet` : w.kind === "embedded" ? "Built-in devnet wallet" : "No wallet yet"}</p>
          {!w.kind && (
            <p className="mt-2 text-xs leading-relaxed text-paper-3">
              {w.canLogin ? "Connect your own wallet, or create one with your X account and get test mUSDC." : "Connect a browser wallet to trade."}
            </p>
          )}
          {addr && (
            <button
              className="num mt-2 block w-full truncate text-left text-xs text-paper-2 hover:text-paper"
              onClick={() => {
                navigator.clipboard.writeText(addr);
                setNote("Address copied");
              }}
              title="Copy address"
            >
              {addr}
            </button>
          )}
          {w.balances && (
            <p className="num mt-3 flex justify-between text-xs text-paper-3">
              <span className="flex items-center gap-1">
                <span className="text-paper">{w.balances.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span> mUSDC
                <Info>mUSDC is devnet play money with no value. SOL pays network fees. Use Get test funds when either runs low.</Info>
              </span>
              <span>
                <span className="text-paper">{w.balances.sol.toFixed(3)}</span> SOL
              </span>
            </p>
          )}
          {w.error && <p className="num mt-2 text-xs text-fade">{w.error}</p>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(
              [
                ["/me", "Profile", "follows, saved"],
                ["/portfolio", "Portfolio", "positions, P&L"],
              ] as const
            ).map(([href, t, sub]) => (
              <Link key={href} href={href} onClick={() => setOpen(false)} className="rounded-[3px] border border-rule px-3 py-2 text-xs text-paper hover:border-paper-3">
                {t}
                <span className="block text-[11px] text-paper-3">{sub}</span>
              </Link>
            ))}
          </div>
          <ShowHandle />

          {w.kind ? (
            <div className="mt-4 space-y-2">
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setNote((await w.fund()) ?? "Sent test mUSDC and fee SOL");
                  setBusy(false);
                }}
                className="w-full rounded-[3px] bg-paper py-2 text-xs font-semibold text-ink disabled:opacity-40"
              >
                {busy ? "Requesting…" : "Get test funds"}
              </button>
              {w.kind === "browser" && (
                <button onClick={() => w.disconnect()} className="w-full rounded-[3px] border border-rule py-2 text-xs text-paper-2 hover:border-paper-3">
                  {w.canLogin ? "Disconnect, use the built-in wallet" : "Disconnect"}
                </button>
              )}
            </div>
          ) : null}
          {w.kind !== "browser" && (
            <div className="mt-4 space-y-2">
              {!w.kind && w.canLogin && (
                <button
                  onClick={() => {
                    setOpen(false);
                    w.login();
                  }}
                  className="w-full rounded-[3px] bg-paper py-2 text-xs font-semibold text-ink"
                >
                  Create a wallet with X
                </button>
              )}
              {w.available.length ? (
                w.available.map((x) => (
                  <button
                    key={x.name}
                    onClick={() => w.connect(x.name)}
                    className="flex w-full items-center gap-3 rounded-[3px] border border-rule px-3 py-2 text-xs text-paper hover:border-paper-3"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.icon} alt="" width={18} height={18} />
                    Connect {x.name}
                  </button>
                ))
              ) : (
                <p className="text-xs leading-relaxed text-paper-3">
                  No browser wallet found. Install Phantom, Solflare or Backpack and set it to devnet{w.kind === "embedded" ? ", or keep using the built-in wallet" : ""}.
                </p>
              )}
            </div>
          )}
          {note && <p className="num mt-3 text-xs text-paper-2">{note}</p>}
          <p className="mt-4 border-t border-rule pt-3 text-[11px] leading-relaxed text-paper-3">
            mUSDC is pm-AMM&apos;s devnet test dollar. It has no value. Everything here is play money.
          </p>
        </div>
      )}
    </div>
  );
}
