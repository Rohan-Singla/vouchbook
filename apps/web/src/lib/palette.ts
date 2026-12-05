import type { MarketKind } from "@backtake/shared";

/**
 * Identity colours. Coins wear their own brand colour; market types get one hue each. These mark
 * what a thing is (a dot, an edge, a sparkline), never which side wins: that stays Back and Fade.
 */
export const COIN_COLOR: Record<string, string> = {
  BTC: "#F7931A",
  ETH: "#8C9EF5",
  SOL: "#14F195",
  "Fear & Greed": "#F5B642",
};

export const KIND_COLOR: Record<MarketKind, string> = {
  above: "#7CB4FF",
  below: "#7CB4FF",
  range: "#4FD1C5",
  "hit-high": "#F5B642",
  "hit-low": "#F5B642",
  outperform: "#FF8FB1",
  "fear-greed": "#FF9F43",
};

/** Wrapped and bridged tickers count as the coin they track. */
const ALIAS: Record<string, string> = { WBTC: "BTC", CBBTC: "BTC", TBTC: "BTC", WETH: "ETH", WSOL: "SOL" };
export const canonicalToken = (sym: string) => ALIAS[sym.toUpperCase()] ?? sym.toUpperCase();
