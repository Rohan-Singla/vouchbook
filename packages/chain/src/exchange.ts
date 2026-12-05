/**
 * Server-side helpers for the order-book exchange: a reader, Ed25519 signing and checking with a
 * local key, and the instruction that proves an order's signature to the program.
 */
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { AnchorProvider, Program, Wallet, type IdlAccounts } from "@anchor-lang/core";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { ED25519_PROGRAM_ID, ed25519Data, exchangePdas, orderMessage, vouchExchangeIdl, type Order, type VouchExchange } from "@backtake/shared";
import { connection } from "./index";

export type ExchangeMarket = IdlAccounts<VouchExchange>["market"];
export type ExchangePosition = IdlAccounts<VouchExchange>["position"];

/** The exchange program; with a keypair it can sign, without one it only reads. */
export function exchangeProgram(kp: Keypair = Keypair.generate()) {
  return new Program<VouchExchange>(vouchExchangeIdl as VouchExchange, new AnchorProvider(connection(), new Wallet(kp), { commitment: "confirmed" }));
}
let reader: Program<VouchExchange> | null = null;
export const exchangeReader = () => (reader ??= exchangeProgram());

const PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI = Buffer.from("302a300506032b6570032100", "hex");

/** Ed25519 signature with a local keypair: the same bytes a wallet's signMessage returns. */
export function signBytes(kp: Keypair, msg: Uint8Array): Uint8Array {
  const key = createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(kp.secretKey.slice(0, 32))]), format: "der", type: "pkcs8" });
  return new Uint8Array(sign(null, Buffer.from(msg), key));
}

export function verifyBytes(owner: PublicKey, msg: Uint8Array, signature: Uint8Array): boolean {
  if (signature.length !== 64) return false;
  const key = createPublicKey({ key: Buffer.concat([SPKI, owner.toBuffer()]), format: "der", type: "spki" });
  return verify(null, Buffer.from(msg), key, Buffer.from(signature));
}

export const ed25519Ix = (entries: Parameters<typeof ed25519Data>[0]) =>
  new TransactionInstruction({ programId: ED25519_PROGRAM_ID, keys: [], data: Buffer.from(ed25519Data(entries)) });

/** The ed25519 entry for one signed order. */
export const orderProof = (o: Order, market: string, signature: Uint8Array) => ({
  publicKey: new PublicKey(o.owner).toBytes(),
  message: new TextEncoder().encode(orderMessage(o, market)),
  signature,
});

/** Free mUSDC per owner inside the exchange (0 for owners who never deposited), base units. */
export async function traderBalances(owners: string[]): Promise<Map<string, number>> {
  const coder = exchangeReader().coder.accounts;
  const infos = await connection().getMultipleAccountsInfo(owners.map((o) => exchangePdas.trader(new PublicKey(o))));
  return new Map(owners.map((o, i) => [o, infos[i] ? Number(coder.decode("trader", infos[i]!.data).balance.toString()) : 0]));
}

export async function positionOf(market: PublicKey, owner: PublicKey): Promise<ExchangePosition | null> {
  return exchangeReader().account.position.fetchNullable(exchangePdas.position(market, owner));
}
