/** On-chain price: mantissa * 10^expo. Mirrors `Price` in the take_registry program. */
export interface Price {
  mantissa: bigint;
  expo: number;
}

/** "0.00002301" -> { mantissa: 2301n, expo: -8 }. Exact, no float rounding. */
export function parsePrice(decimal: string): Price {
  const s = decimal.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`not a plain positive decimal: ${decimal}`);
  const [int, frac = ""] = s.split(".");
  const trimmed = frac.replace(/0+$/, "");
  const mantissa = BigInt((int + trimmed).replace(/^0+(?=\d)/, ""));
  if (mantissa === 0n) throw new Error("price must be > 0");
  return { mantissa, expo: -trimmed.length };
}

/** Float from an API -> Price, keeping `sig` significant digits. */
export function priceFromNumber(n: number, sig = 10): Price {
  if (!(n > 0) || !Number.isFinite(n)) throw new Error(`bad price ${n}`);
  return parsePrice(n.toPrecision(sig).includes("e") ? n.toFixed(20) : n.toPrecision(sig));
}

export function formatPrice(p: Price): string {
  const digits = p.mantissa.toString();
  if (p.expo >= 0) return digits + "0".repeat(p.expo);
  const pad = digits.padStart(-p.expo + 1, "0");
  return `${pad.slice(0, p.expo)}.${pad.slice(p.expo)}`;
}

/** Strictly greater, exact across exponents. Same rule as the program. */
export function priceGt(a: Price, b: Price): boolean {
  const lo = Math.min(a.expo, b.expo);
  return a.mantissa * 10n ** BigInt(a.expo - lo) > b.mantissa * 10n ** BigInt(b.expo - lo);
}
