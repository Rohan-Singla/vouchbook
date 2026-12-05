/** Wrapped and bridged tickers count as the coin they track. */
const ALIAS: Record<string, string> = { WBTC: "BTC", CBBTC: "BTC", TBTC: "BTC", WETH: "ETH", WSOL: "SOL" };
export const canonicalToken = (sym: string) => ALIAS[sym.toUpperCase()] ?? sym.toUpperCase();

/** The big coins, in the order they are listed. */
export const MAJORS = [
  { sym: "BTC", name: "Bitcoin", id: "bitcoin" },
  { sym: "ETH", name: "Ethereum", id: "ethereum" },
  { sym: "SOL", name: "Solana", id: "solana" },
] as const;
