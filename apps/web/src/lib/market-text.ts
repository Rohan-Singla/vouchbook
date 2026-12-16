import { formatPrice, relativeSymbols, type Price } from "@backtake/shared";
import { shortTime, usd, usdObserved } from "./format";
import type { Take } from "./takes";

const num = (p: Price) => Number(formatPrice(p));

/** What one side of a market means, in a few words: "SOL ends above $60". */
export function sideText(t: Take, side: "yes" | "no"): string {
  const yes = side === "yes";
  const line = usd(t.threshold);
  switch (t.kind) {
    case "below":
      return yes ? `${t.asset} ends below ${line}` : `${t.asset} ends at or above ${line}`;
    case "range": {
      const hi = usd(t.upper ?? t.threshold);
      return yes ? `${t.asset} ends between ${line} and ${hi}` : `${t.asset} ends outside ${line} to ${hi}`;
    }
    case "hit-high":
      return yes ? `${t.asset} trades above ${line} before ${shortTime(t.deadlineTs)}` : `${t.asset} never trades above ${line}`;
    case "hit-low":
      return yes ? `${t.asset} trades below ${line} before ${shortTime(t.deadlineTs)}` : `${t.asset} never trades below ${line}`;
    case "outperform": {
      const { a, b } = relativeSymbols(t.asset);
      return yes ? `${a} beats ${b}` : `${a} does not beat ${b}`;
    }
    case "fear-greed":
      return yes ? `Fear & Greed ends above ${formatPrice(t.threshold)}` : `Fear & Greed ends at ${formatPrice(t.threshold)} or lower`;
    case "long":
    case "short":
      return yes ? `the ${t.asset} ${t.kind} hits ${line} before ${usd(t.stop ?? t.threshold)}` : `the ${t.asset} ${t.kind} is stopped out or runs out of time`;
    default:
      return yes ? `${t.asset} ends above ${line}` : `${t.asset} ends at or below ${line}`;
  }
}

/** The creator's call in plain words. */
export const claimText = (t: Take) => sideText(t, t.creatorSide);

/** A settled value as people read it: "$57.27", "index 23", "SOL +3.4% vs ETH". */
export function valueText(t: Take, v: Price): string {
  if (t.kind === "fear-greed") return `index ${formatPrice(v)}`;
  if (t.kind === "outperform") {
    const { a, b } = relativeSymbols(t.asset);
    const d = (num(v) - 1) * 100;
    return `${a} ${d >= 0 ? "+" : ""}${d.toFixed(2)}% vs ${b}`;
  }
  return usdObserved(v, t.threshold, t.upper, t.stop);
}

/** Where the number comes from, as one rule sentence. */
export function sourceText(t: Take, poolName?: string, dex?: string): string {
  const pool = `${poolName ?? t.asset} pool${dex ? ` on ${dex}` : ""}`;
  switch (t.kind) {
    case "fear-greed":
      return "The value comes from CoinGecko's Fear & Greed index (its /global/fear_and_greed_chart API), published the morning after the day ends.";
    case "outperform":
      return "Prices come from CoinGecko's aggregated coin prices (its /coins/market_chart API), the first point at or after each time (CoinGecko keeps hourly points for past times, so a reading can be up to an hour later). CoinGecko may revise them for up to two days; the value read at resolution is recorded with a hash of the response.";
    case "hit-high":
    case "hit-low":
    case "long":
    case "short":
      return `The price comes from CoinGecko's 1-minute candles for the ${pool}, every candle from the end of the pre-market to the deadline.`;
    default:
      return `The price comes from CoinGecko's 1-minute candles for the ${pool}. A minute with no trades keeps the previous close.`;
  }
}

/** Short line for compact places: "above $60", "$55 to $60", "ETH", "index 50". */
export function lineText(t: Take): string {
  switch (t.kind) {
    case "range":
      return `${usd(t.threshold)} to ${usd(t.upper ?? t.threshold)}`;
    case "outperform":
      return `vs ${relativeSymbols(t.asset).b}`;
    case "fear-greed":
      return `index ${formatPrice(t.threshold)}`;
    case "long":
    case "short":
      return `TP ${usd(t.threshold)} · SL ${usd(t.stop ?? t.threshold)}`;
    case "below":
    case "hit-low":
      return `below ${usd(t.threshold)}`;
    default:
      return `above ${usd(t.threshold)}`;
  }
}
