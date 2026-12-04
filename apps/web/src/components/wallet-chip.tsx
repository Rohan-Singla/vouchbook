"use client";
import { useState } from "react";
import { useWallet } from "@/lib/wallet";
import { shortAddr } from "@/lib/format";

export function WalletChip() {
  const { publicKey, balances, status, error } = useWallet();
  const [copied, setCopied] = useState(false);

  if (status === "error") return <span className="num text-xs text-fade" title={error ?? ""}>wallet error</span>;
  if (!publicKey || status !== "ready") return <span className="num text-xs text-paper-3">funding wallet…</span>;

  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(publicKey.toBase58());
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      className="num flex items-center gap-3 rounded-[2px] border border-rule px-2.5 py-1 text-xs text-paper-2 hover:border-paper-3"
      title="Devnet burner wallet. Click to copy the address."
    >
      <span className="text-paper">{balances ? balances.usdc.toFixed(0) : "–"}</span>
      <span className="text-paper-3">mUSDC</span>
      <span className="hidden text-paper-3 sm:inline">{copied ? "copied" : shortAddr(publicKey.toBase58())}</span>
    </button>
  );
}
