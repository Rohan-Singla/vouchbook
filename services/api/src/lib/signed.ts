import { createPublicKey, verify } from "node:crypto";
import { PublicKey } from "@solana/web3.js";

/** True when `signature` (base64) is `wallet`'s ed25519 signature of `message`. */
export function signedBy(wallet: PublicKey, message: string, signature: string): boolean {
  try {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(wallet.toBytes()).toString("base64url") }, format: "jwk" });
    return verify(null, Buffer.from(message), key, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}
