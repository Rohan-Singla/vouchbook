import { Keypair, PublicKey } from "@solana/web3.js";
import { exchangeProgram, signBytes } from "@backtake/chain";
import { orderMessage, type Order } from "@backtake/shared";

export const exchange = (kp: Keypair) => exchangeProgram(kp);
export { ed25519Ix, signBytes } from "@backtake/chain";

export function signOrder(kp: Keypair, order: Order, market: PublicKey) {
  const message = new TextEncoder().encode(orderMessage(order, market.toBase58()));
  return { order, message, signature: signBytes(kp, message), publicKey: kp.publicKey.toBytes() };
}
