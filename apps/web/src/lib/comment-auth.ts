"use client";
import { useCallback } from "react";
import { useWallet as useAdapter } from "@solana/wallet-adapter-react";
import { commentAuthMessage } from "@backtake/shared";
import { useWallet } from "./wallet";
import { useXLogin } from "./x-login";

const KEY = "vouch-comment-auth";
/** Matches the API's window, less a margin so a cached proof is not used right as it expires. */
const MAX_AGE_SECS = 3600 - 120;

interface Proof {
  wallet: string;
  ts: number;
  signature: string;
}

function readProof(wallet: string): Proof | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Proof | null;
    return p && p.wallet === wallet && Date.now() / 1000 - p.ts < MAX_AGE_SECS ? p : null;
  } catch {
    return null;
  }
}
/** Drops the cached proof, so the next post or like asks the wallet to sign again. */
export function forgetCommentProof() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing cached to drop
  }
}

function writeProof(p: Proof) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private mode: the wallet asks again on the next post, nothing else breaks.
  }
}

/**
 * Who comments and likes: the X login when there is one, else a connected browser wallet that signs
 * one message an hour (no transaction). `id` is what the API stores as the author, so "liked by
 * me" compares against it. `headers()` asks the wallet to sign when no fresh proof is cached.
 */
export function useCommentAuth() {
  const x = useXLogin();
  const w = useWallet();
  const adapter = useAdapter();
  const wallet = w.kind === "browser" ? (w.publicKey?.toBase58() ?? null) : null;
  const mode: "x" | "wallet" | null = x.handle ? "x" : wallet ? "wallet" : null;

  const headers = useCallback(async (): Promise<Record<string, string>> => {
    if (mode === "x") return x.authHeaders();
    if (!wallet) throw new Error("connect a wallet or log in with X first");
    let p = readProof(wallet);
    if (!p) {
      if (!adapter.signMessage) throw new Error(`${w.walletName ?? "This wallet"} cannot sign messages; log in with X instead`);
      const ts = Math.floor(Date.now() / 1000);
      const sig = await adapter.signMessage(new TextEncoder().encode(commentAuthMessage(wallet, ts)));
      p = { wallet, ts, signature: btoa(String.fromCharCode(...sig)) };
      writeProof(p);
    }
    return { "x-wallet": p.wallet, "x-wallet-ts": String(p.ts), "x-wallet-sig": p.signature };
  }, [mode, wallet, x, adapter, w.walletName]);

  return { mode, id: mode === "x" ? x.handle! : wallet, headers };
}
