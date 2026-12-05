import { createPrivateKey, sign } from "node:crypto";
import { Program } from "@anchor-lang/core";
import { Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { ED25519_PROGRAM_ID, ed25519Data, orderMessage, vouchExchangeIdl, type Order, type VouchExchange } from "@backtake/shared";
import { provider } from "./env";

export function exchange(kp: Keypair) {
  return new Program<VouchExchange>(vouchExchangeIdl as VouchExchange, provider(kp));
}

const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");

/** Ed25519 signature over `msg` with a local keypair (what a wallet's signMessage returns). */
export function signBytes(kp: Keypair, msg: Uint8Array): Uint8Array {
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, Buffer.from(kp.secretKey.slice(0, 32))]), format: "der", type: "pkcs8" });
  return new Uint8Array(sign(null, Buffer.from(msg), key));
}

export function signOrder(kp: Keypair, order: Order, market: PublicKey) {
  const message = new TextEncoder().encode(orderMessage(order, market.toBase58()));
  return { order, message, signature: signBytes(kp, message), publicKey: kp.publicKey.toBytes() };
}

export const ed25519Ix = (entries: Parameters<typeof ed25519Data>[0]) =>
  new TransactionInstruction({ programId: ED25519_PROGRAM_ID, keys: [], data: ed25519Data(entries) });

export type { Transaction };
