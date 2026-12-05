import { formatPrice, type Price } from "./price";

/**
 * Market types. On chain a market is a price source plus a comparison; the kind is how we name
 * the combination. "Up or down" is not a kind of its own: it is an "above" market whose line is
 * the price when it was listed.
 */
export type Comparator = "above" | "below" | "between";
export type PriceSource =
  | "coingecko-onchain-ohlcv"
  | "coingecko-fear-greed"
  | "coingecko-relative"
  | "coingecko-onchain-high"
  | "coingecko-onchain-low";
export type MarketKind = "above" | "below" | "range" | "hit-high" | "hit-low" | "outperform" | "fear-greed";

export function kindOf(source: PriceSource, comparator: Comparator): MarketKind {
  if (source === "coingecko-fear-greed") return "fear-greed";
  if (source === "coingecko-relative") return "outperform";
  if (source === "coingecko-onchain-high") return "hit-high";
  if (source === "coingecko-onchain-low") return "hit-low";
  return comparator === "below" ? "below" : comparator === "between" ? "range" : "above";
}

/** The source and comparison a kind is stored as. */
export function partsOf(kind: MarketKind): { source: PriceSource; comparator: Comparator } {
  switch (kind) {
    case "below":
      return { source: "coingecko-onchain-ohlcv", comparator: "below" };
    case "range":
      return { source: "coingecko-onchain-ohlcv", comparator: "between" };
    case "hit-high":
      return { source: "coingecko-onchain-high", comparator: "above" };
    case "hit-low":
      return { source: "coingecko-onchain-low", comparator: "below" };
    case "outperform":
      return { source: "coingecko-relative", comparator: "above" };
    case "fear-greed":
      return { source: "coingecko-fear-greed", comparator: "above" };
    default:
      return { source: "coingecko-onchain-ohlcv", comparator: "above" };
  }
}

/** Uses the pool's 1-minute candles (so it needs a liquid pool and has a price chart). */
export const usesPool = (k: MarketKind) => k === "above" || k === "below" || k === "range" || k === "hit-high" || k === "hit-low";

// Anchor enum forms, as the registry IDL encodes them.
const SOURCE_CHAIN: Record<PriceSource, string> = {
  "coingecko-onchain-ohlcv": "coinGeckoOnchainOhlcv",
  "coingecko-fear-greed": "coinGeckoFearGreed",
  "coingecko-relative": "coinGeckoRelative",
  "coingecko-onchain-high": "coinGeckoOnchainHigh",
  "coingecko-onchain-low": "coinGeckoOnchainLow",
};
export const sourceToChain = (s: PriceSource) => ({ [SOURCE_CHAIN[s]]: {} });
export function sourceFromChain(e: object): PriceSource {
  const k = Object.keys(e)[0];
  return (Object.entries(SOURCE_CHAIN).find(([, v]) => v === k)?.[0] ?? "coingecko-onchain-ohlcv") as PriceSource;
}
type ChainPrice = { mantissa: { toString(): string }; expo: number };
export function comparatorFromChain(e: object): { comparator: Comparator; upper: Price | null } {
  const k = Object.keys(e)[0];
  if (k === "between") {
    const u = (e as { between: { upper: ChainPrice } }).between.upper;
    return { comparator: "between", upper: { mantissa: BigInt(u.mantissa.toString()), expo: u.expo } };
  }
  return { comparator: k === "below" ? "below" : "above", upper: null };
}

/** "solana,ethereum" for an outperform market: the two CoinGecko coin ids. */
export const relativePair = (pool: string) => {
  const [a, b] = pool.split(",");
  return { a: a ?? "", b: b ?? "" };
};
/** "SOL vs ETH" back to its two symbols. */
export const relativeSymbols = (asset: string) => {
  const [a, b] = asset.split(/\s+vs\s+/i);
  return { a: a ?? asset, b: b ?? "" };
};

/** The UTC day a Fear & Greed market is about (its deadline is 00:00 UTC after it), e.g. "Dec 6 (UTC)". */
export const fngDay = (deadlineTs: number) =>
  new Date((deadlineTs - 86400) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) + " (UTC)";

export interface Describable {
  kind: MarketKind;
  asset: string;
  pool: string;
  threshold: Price;
  upper: Price | null;
  deadlineTs: number;
}

/** The market as a question. `usd` formats a price line, `when` a timestamp. */
export function questionText(m: Describable, usd: (p: Price) => string, when: (ts: number) => string): string {
  switch (m.kind) {
    case "below":
      return `Will ${m.asset} be below ${usd(m.threshold)} on ${when(m.deadlineTs)}?`;
    case "range":
      return `Will ${m.asset} be between ${usd(m.threshold)} and ${usd(m.upper ?? m.threshold)} on ${when(m.deadlineTs)}?`;
    case "hit-high":
      return `Will ${m.asset} hit ${usd(m.threshold)} before ${when(m.deadlineTs)}?`;
    case "hit-low":
      return `Will ${m.asset} drop to ${usd(m.threshold)} before ${when(m.deadlineTs)}?`;
    case "outperform": {
      const { a, b } = relativeSymbols(m.asset);
      return `Will ${a} outperform ${b} by ${when(m.deadlineTs)}?`;
    }
    case "fear-greed":
      return `Will the Fear & Greed index be above ${formatPrice(m.threshold)} on ${fngDay(m.deadlineTs)}?`;
    default:
      return `Will ${m.asset} be above ${usd(m.threshold)} on ${when(m.deadlineTs)}?`;
  }
}

/** What Yes means, as one sentence of the rules. */
export function yesRule(m: Describable & { windowSecs: number }, usd: (p: Price) => string, when: (ts: number) => string): string {
  const mins = Math.round(m.windowSecs / 60);
  const mean = `the average ${m.asset} price over the ${mins} minutes before ${when(m.deadlineTs)}`;
  switch (m.kind) {
    case "below":
      return `Yes if ${mean} is strictly below ${usd(m.threshold)}. Exactly at the line counts as No.`;
    case "range":
      return `Yes if ${mean} is strictly above ${usd(m.threshold)} and strictly below ${usd(m.upper ?? m.threshold)}. Landing exactly on either edge counts as No.`;
    case "hit-high":
      return `Yes if any 1-minute candle's high trades strictly above ${usd(m.threshold)} between the end of the pre-market and ${when(m.deadlineTs)}.`;
    case "hit-low":
      return `Yes if any 1-minute candle's low trades strictly below ${usd(m.threshold)} between the end of the pre-market and ${when(m.deadlineTs)}.`;
    case "outperform": {
      const { a, b } = relativeSymbols(m.asset);
      return `Yes if ${a}'s price change from the end of the pre-market to ${when(m.deadlineTs)} is strictly better than ${b}'s. A tie counts as No.`;
    }
    case "fear-greed":
      return `Yes if CoinGecko's Fear & Greed index for ${fngDay(m.deadlineTs)} is strictly above ${formatPrice(m.threshold)}. CoinGecko publishes that value the next morning.`;
    default:
      return `Yes if ${mean} is strictly above ${usd(m.threshold)}. Exactly at the line counts as No.`;
  }
}

export const KIND_LABEL: Record<MarketKind, string> = {
  above: "Above",
  below: "Below",
  range: "Price range",
  "hit-high": "Hit price",
  "hit-low": "Drop to price",
  outperform: "Outperforms",
  "fear-greed": "Fear & Greed",
};
