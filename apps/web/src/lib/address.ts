import { PublicKey } from "@solana/web3.js";

/** True when `s` is a wallet address written exactly as Solana writes it (canonical base58). */
export function isAddress(s: string | null | undefined): s is string {
  if (!s || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  try {
    return new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
}
