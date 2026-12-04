import { formatPrice, type Price } from "@backtake/shared";

/** Display price: 4 decimals at most above $1, 4 significant digits below. Exact value stays on-chain. */
export function usd(p: Price): string {
  const exact = formatPrice(p);
  const n = Number(exact);
  if (n >= 1) return `$${exact.includes(".") ? String(Number(n.toFixed(4))) : exact}`;
  // 4 significant digits in plain decimals: toPrecision switches to exponent notation below 1e-6.
  const decimals = Math.min(20, Math.max(0, 3 - Math.floor(Math.log10(n))));
  return `$${n.toFixed(decimals).replace(/0+$/, "").replace(/\.$/, "")}`;
}

/** Two prices shown side by side: exact when the rounded forms would look equal. */
export function usdPair(a: Price, b: Price): [string, string] {
  return usd(a) === usd(b) ? [`$${formatPrice(a)}`, `$${formatPrice(b)}`] : [usd(a), usd(b)];
}

export function usdNum(n: number): string {
  if (!Number.isFinite(n)) return "n/a";
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(4)}`;
}

export const musdc = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} mUSDC`;
export const pct = (p: number) => `${Math.round(p * 100)}%`;
export const shortAddr = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

/** 1h 04m / 4m 12s / 38s */
export function countdown(secs: number): string {
  if (secs <= 0) return "0s";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export function utc(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
}

export function ago(ts: number, now: number): string {
  const s = now - ts;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** "Dec 4, 14:45 UTC" */
export function shortUtc(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)} UTC`;
}

/** Signed mUSDC amount: "+12.40" / "-3.00". */
export const signed = (n: number) => `${n >= 0 ? "+" : "-"}${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
