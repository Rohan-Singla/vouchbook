import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { formatPrice, type Price } from "./price";

/**
 * The contract a take settles on. Fixed before the challenge opens; its sha256 is stored
 * on-chain as `terms_hash`, so anyone can check a terms page against the registry.
 */
export interface Terms {
  version: 1;
  asset: string; // display symbol, e.g. "SOL"
  network: string; // CoinGecko on-chain network id, e.g. "solana"
  pool: string; // pool address whose candles settle the take
  comparator: "above"; // strictly above
  threshold: Price;
  observationWindowSecs: number; // mean of 1m closes over this window, ending at the deadline
  priceSource: "coingecko-onchain-ohlcv";
  commitEndTs: number;
  deadlineTs: number;
}

/** Stable key order, prices as decimal strings, no whitespace. */
export function canonicalTerms(t: Terms): string {
  return JSON.stringify({
    version: t.version,
    asset: t.asset,
    network: t.network,
    pool: t.pool,
    comparator: t.comparator,
    threshold: formatPrice(t.threshold),
    observationWindowSecs: t.observationWindowSecs,
    priceSource: t.priceSource,
    commitEndTs: t.commitEndTs,
    deadlineTs: t.deadlineTs,
  });
}

export function termsHash(t: Terms): Uint8Array {
  return sha256(utf8ToBytes(canonicalTerms(t)));
}

export const termsHashHex = (t: Terms) => bytesToHex(termsHash(t));

/** "Will SOL/USD be strictly above $70 at 2026-12-06 00:00 UTC?" */
export function termsQuestion(t: Terms): string {
  const when = new Date(t.deadlineTs * 1000).toISOString().replace("T", " ").slice(0, 16);
  return `Will ${t.asset} be strictly above $${formatPrice(t.threshold)} at ${when} UTC?`;
}
