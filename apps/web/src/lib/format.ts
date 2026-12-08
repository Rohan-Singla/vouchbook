import { formatPrice, type Price } from "@backtake/shared";

/** Display price: 4 decimals at most above $1, 4 significant digits below. Exact value stays on-chain. */
export function usd(p: Price): string {
  const exact = formatPrice(p);
  const n = Number(exact);
  // Thousands separators from 1,000 up: "$180,000", "$43,250.5".
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  if (n >= 1) return `$${exact.includes(".") ? String(Number(n.toFixed(4))) : exact}`;
  // 4 significant digits in plain decimals: toPrecision switches to exponent notation below 1e-6.
  const decimals = Math.min(20, Math.max(0, 3 - Math.floor(Math.log10(n))));
  return `$${n.toFixed(decimals).replace(/0+$/, "").replace(/\.$/, "")}`;
}

/** Two prices shown side by side: exact when the rounded forms would look equal. */
export function usdPair(a: Price, b: Price): [string, string] {
  return usd(a) === usd(b) ? [`$${formatPrice(a)}`, `$${formatPrice(b)}`] : [usd(a), usd(b)];
}

/** A resolved value, shown in full wherever rounding would put it on one of the market's lines. */
export function usdObserved(observed: Price, ...lines: (Price | null | undefined)[]): string {
  return lines.some((l) => l && usd(l) === usd(observed)) ? `$${formatPrice(observed)}` : usd(observed);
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

/** Fixed UTC form: for server-rendered images and next to local times where the exact instant matters. */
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

/**
 * The viewer's timezone name: "IST", "PST", "CET"... Some locales only offer "GMT+5:30", so try a
 * few and take the first real abbreviation; the offset form is the fallback, and still exact.
 */
let zoneCache: string | null = null;
function zoneName(): string {
  if (zoneCache) return zoneCache;
  const at = new Date();
  const names = [undefined, "en-IN", "en-GB", "en-US"].map(
    (loc) => new Intl.DateTimeFormat(loc, { timeZoneName: "short" }).formatToParts(at).find((x) => x.type === "timeZoneName")?.value ?? "",
  );
  zoneCache = names.find((n) => n && !/^(GMT|UTC)[+-]/.test(n)) ?? names[0] ?? "local";
  return zoneCache;
}

const parts = (ts: number, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { hourCycle: "h12", ...opts }).format(new Date(ts * 1000));

/** "Dec 4, 8:15 PM IST" in the viewer's timezone. */
export function shortTime(ts: number): string {
  return `${parts(ts, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${zoneName()}`;
}

/** "Dec 4, 2026, 8:15 PM IST" in the viewer's timezone. */
export function fullTime(ts: number): string {
  return `${parts(ts, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${zoneName()}`;
}

/** "8:15 PM" in the viewer's timezone, for chart axes. */
export const clockTime = (ts: number) => parts(ts, { hour: "numeric", minute: "2-digit" });
/** "Dec 4" in the viewer's timezone. */
export const dayLabel = (ts: number) => parts(ts, { month: "short", day: "numeric" });
export const zoneLabel = () => zoneName();

/** A share price from a probability: 0.29 -> "$0.29". */
export const cents = (p: number) => `$${p.toFixed(2)}`;

/** Signed mUSDC amount: "+12.40" / "-3.00". */
export const signed = (n: number) => `${n >= 0 ? "+" : "-"}${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A post as a one-line quote: no t.co links, no line breaks. */
export const cleanQuote = (s: string) => s.replace(/https?:\/\/t\.co\/\S+/g, "").replace(/\s+/g, " ").trim();

const pad2 = (n: number) => String(n).padStart(2, "0");
/** A datetime-local input value ("2026-12-06T18:00") for a unix time, in the viewer's timezone. */
export function localInput(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
