import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { formatPrice, type Price } from "./price";
import { kindOf, questionText, type Comparator, type PriceSource } from "./market";

/**
 * The contract a take settles on. Fixed before the challenge opens; its sha256 is stored
 * on-chain as `terms_hash`, so anyone can check a terms page against the registry.
 */
export interface Terms {
  version: 1;
  asset: string; // display symbol, e.g. "SOL"
  network: string; // CoinGecko on-chain network id, e.g. "solana"
  pool: string; // pool address whose candles settle the take
  comparator: Comparator; // strict on every edge
  threshold: Price;
  /** Upper line of a "between" market. Absent otherwise, so older terms hash exactly as before. */
  upper?: Price;
  /** A trade's stop. Absent otherwise, for the same reason. */
  stop?: Price;
  observationWindowSecs: number; // mean of 1m closes over this window, ending at the deadline
  priceSource: PriceSource;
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
    ...(t.comparator === "between" && t.upper ? { upper: formatPrice(t.upper) } : {}),
    ...(t.stop ? { stop: formatPrice(t.stop) } : {}),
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

/** "Will SOL be above $70 on 2026-12-06 00:00 UTC?" */
export function termsQuestion(t: Terms): string {
  const when = (ts: number) => new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  return questionText(
    { kind: kindOf(t.priceSource, t.comparator), asset: t.asset, pool: t.pool, threshold: t.threshold, upper: t.upper ?? null, stop: t.stop ?? null, deadlineTs: t.deadlineTs },
    (p) => `$${formatPrice(p)}`,
    when,
  );
}
