/**
 * The Vouchbook exchange (programs/vouch_exchange): addresses, the signed order format and the
 * price arithmetic, shared by the matcher, the keeper and the browser. `orderMessage` must stay
 * byte-identical to `order_message` in the program, or no signature will verify.
 */
import { PublicKey } from "@solana/web3.js";

export const VOUCH_EXCHANGE_PROGRAM_ID = new PublicKey("5PHVkeXQ2LofzNsxaKBTFAiRb1jGYaTFq8eSGoQTtinD");
export const ED25519_PROGRAM_ID = new PublicKey("Ed25519SigVerify111111111111111111111111111");
/**
 * One devnet key holds the registry's curator and resolver roles and is the exchange operator
 * (it settles matches). Disclosed on every market page.
 */
export const OPERATOR_KEY = new PublicKey("8HnwA9vyAVT9aBHLamzhV62xq8FgrAQkUbrcZmBicGCK");
/** Prices are basis points of 1 mUSDC: 6200 is 0.62. */
export const BPS = 10_000;
/** Shares and mUSDC both have 6 decimals; one share pays 1 mUSDC if it wins. */
export const UNIT = 1_000_000;
/** Taker fee on live trades: half to Vouchbook, half to the market's pot. */
export const TAKER_FEE_BPS = 200;

export type OrderSide = "buy" | "sell";
export type Outcome = "yes" | "no";

export interface Order {
  owner: string;
  side: OrderSide;
  outcome: Outcome;
  /** Limit: the most a buy pays, the least a sell accepts, per share (1 to 9999). */
  priceBps: number;
  /** Shares in base units (1_000_000 = 1 share). */
  size: number;
  nonce: string;
  /** Unix seconds. */
  expiry: number;
}

export interface SignedOrder extends Order {
  market: string;
  /** base64 ed25519 signature over `orderMessage`. */
  signature: string;
}

// Uint8Array, not Buffer: this module runs in the browser too.
const u64 = (n: number | bigint | string) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
};
const text = (s: string) => new TextEncoder().encode(s);

export const exchangePdas = {
  config: () => PublicKey.findProgramAddressSync([text("config")], VOUCH_EXCHANGE_PROGRAM_ID)[0],
  trader: (owner: PublicKey) => PublicKey.findProgramAddressSync([text("trader"), owner.toBytes()], VOUCH_EXCHANGE_PROGRAM_ID)[0],
  market: (takeId: number) => PublicKey.findProgramAddressSync([text("market"), u64(takeId)], VOUCH_EXCHANGE_PROGRAM_ID)[0],
  position: (market: PublicKey, owner: PublicKey) =>
    PublicKey.findProgramAddressSync([text("position"), market.toBytes(), owner.toBytes()], VOUCH_EXCHANGE_PROGRAM_ID)[0],
  fill: (owner: PublicKey, nonce: string | number | bigint) =>
    PublicKey.findProgramAddressSync([text("fill"), owner.toBytes(), u64(nonce)], VOUCH_EXCHANGE_PROGRAM_ID)[0],
};

/** The exact text a wallet signs for an order. */
export function orderMessage(o: Order, market: string): string {
  const whole = Math.floor(o.size / UNIT);
  const frac = String(o.size % UNIT).padStart(6, "0");
  return `Vouchbook order\nmarket ${market}\n${o.side} ${whole}.${frac} ${o.outcome} at 0.${String(o.priceBps).padStart(4, "0")}\nnonce ${o.nonce} expires ${o.expiry}`;
}

/** Anchor's encoding of an order argument; pass Anchor's BN (kept out of this package). */
export const orderArg = <B>(o: Order, BN: new (v: string) => B) => ({
  owner: new PublicKey(o.owner),
  side: o.side === "buy" ? { buy: {} } : { sell: {} },
  outcome: o.outcome === "yes" ? { yes: {} } : { no: {} },
  priceBps: o.priceBps,
  size: new BN(String(o.size)),
  nonce: new BN(o.nonce),
  expiry: new BN(String(o.expiry)),
});

export const other = (o: Outcome): Outcome => (o === "yes" ? "no" : "yes");

/** q * bps / 10_000 in base units, as the program rounds it. */
export const mulBps = (q: number, bps: number, roundUp = false) => {
  const n = BigInt(q) * BigInt(bps);
  return Number(roundUp ? (n + BigInt(BPS - 1)) / BigInt(BPS) : n / BigInt(BPS));
};

/** mUSDC (base units) a buy order can need at most: its limit cost plus the taker fee. */
export const maxBuyCost = (size: number, priceBps: number) => {
  const notional = mulBps(size, priceBps, true);
  return notional + mulBps(notional, TAKER_FEE_BPS);
};

/** A fresh nonce: time-based so it is unique per wallet without any state. */
export const newNonce = () => (BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000))).toString();

/** Ed25519 program instruction data verifying one or more signatures carried inline. */
export function ed25519Data(entries: { publicKey: Uint8Array; message: Uint8Array; signature: Uint8Array }[]): Uint8Array {
  const header = 2 + entries.length * 14;
  const size = entries.reduce((n, e) => n + 64 + 32 + e.message.length, header);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out[0] = entries.length;
  let at = header;
  entries.forEach((e, i) => {
    const o = 2 + i * 14;
    const sigOff = at;
    const pkOff = sigOff + 64;
    const msgOff = pkOff + 32;
    for (const [k, v] of [[0, sigOff], [2, 0xffff], [4, pkOff], [6, 0xffff], [8, msgOff], [10, e.message.length], [12, 0xffff]] as const) view.setUint16(o + k, v, true);
    out.set(e.signature, sigOff);
    out.set(e.publicKey, pkOff);
    out.set(e.message, msgOff);
    at = msgOff + e.message.length;
  });
  return out;
}
