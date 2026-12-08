import { PublicKey } from "@solana/web3.js";
import { commentAuthMessage } from "@backtake/shared";
import { signedBy } from "./signed";
import { verifiedXHandle } from "./x-auth";

/** How long a signed comment message stays usable. */
const WALLET_AUTH_SECS = 3600;

/**
 * Who is commenting or logging a call: the verified X handle when there is one, else a browser wallet that signed
 * commentAuthMessage within the hour (headers x-wallet, x-wallet-ts, x-wallet-sig). A wallet
 * comments under its address; the page shows its X handle if it has opted in to showing one.
 */
export async function author(req: Request): Promise<{ handle: string; wallet: string | null } | null> {
  const handle = await verifiedXHandle(req);
  if (handle) return { handle, wallet: null };
  const h = req.headers;
  const ts = Number(h.get("x-wallet-ts"));
  if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > WALLET_AUTH_SECS) return null;
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(h.get("x-wallet") ?? "");
  } catch {
    return null;
  }
  const address = wallet.toBase58();
  return signedBy(wallet, commentAuthMessage(address, ts), h.get("x-wallet-sig") ?? "") ? { handle: address, wallet: address } : null;
}
