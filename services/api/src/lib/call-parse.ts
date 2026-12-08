/**
 * Reads a price call out of a post: which coin, what price, which way and by when. Deliberately
 * narrow: it only has to find candidates for a reviewer, who reads the post before anything lists.
 */

export interface ParsedCall {
  asset: string;
  target: number;
  /** "up" when the words say so (or the caller checks the price), "down" for drop words. */
  direction: "up" | "down" | null;
  /** "line" when the call is about where it closes (above, below), "touch" for hits and targets. */
  style: "line" | "touch";
  horizon: string | null;
  deadlineTs: number | null;
}

/** Plain names and tickers people write without a $. */
const NAMED: Record<string, string> = {
  BTC: "BTC", BITCOIN: "BTC", ETH: "ETH", ETHEREUM: "ETH", SOL: "SOL", SOLANA: "SOL",
  JUP: "JUP", BONK: "BONK", WIF: "WIF", JTO: "JTO", PYTH: "PYTH", RAY: "RAY", HYPE: "HYPE",
  POPCAT: "POPCAT", TRUMP: "TRUMP", RENDER: "RENDER", PENGU: "PENGU", FARTCOIN: "FARTCOIN",
};

const NUMBER = String.raw`\$?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?[kKmM]\b)?`;
const UP_WORDS = String.raw`to|target(?:s|ing)?|tp|hit(?:s|ting)?|reach(?:es|ing)?|break(?:s|ing)?(?: out)?(?: above)?|above|over|send(?:s|ing)?(?: it)? to|towards?|pump(?:s|ing)? to`;
const DOWN_WORDS = String.raw`below|under|drop(?:s|ping)? to|dump(?:s|ing)? to|crash(?:es|ing)? to|down to`;
// "Retest 190" can be the highs or the lows: the side comes from where the price is.
const NEUTRAL_WORDS = String.raw`retest(?:s|ing)?`;
// Words need a space before the number ("tp1 105k" is a label, not a target of 1); "<" and ">" may
// touch it ("SOL >200"), but not as half of an arrow ("-> 300" is a target, not a line). A number
// run into x, % or B ("10x", "50%", "$11B") is a multiple, a share or a market cap.
const CALL = new RegExp(String.raw`(?:\b(${DOWN_WORDS}|${NEUTRAL_WORDS}|${UP_WORDS})\s+|(?<![-=])([<>])\s*)(?:the\s+)?${NUMBER}(?![.,]?\d|[%xXbB])`, "i");
const DOWN = new RegExp(String.raw`^(?:${DOWN_WORDS}|<)$`, "i");
const LINE = /^(above|over|below|under|>|<)$/i;
// A number followed by these is a time or a percentage, not a price.
const NOT_PRICE = /^\s*(%|x\b|[ds]?ma\b|ema\b|days?|hours?|hrs?|weeks?|months?|years?|mins?|minutes?|am\b|pm\b)/i;

const REPORTED = /\b(\w+ed|fell|rose|ran|went|came|got|sank|hit|was|were)\s*$/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY = 86400;
/** 00:00 UTC at the end of the day containing `ts`. */
const endOfDay = (ts: number) => Math.floor(ts / DAY) * DAY + DAY;

/** The time frame a post sets, measured from when it was posted. */
export function horizonOf(text: string, postedAt: number): { horizon: string; deadlineTs: number } | null {
  const t = text.toLowerCase();
  let m: RegExpMatchArray | null;
  if ((m = t.match(/\bin (\d{1,3}) ?(hours?|hrs?|h|days?|d|weeks?|w)\b/))) {
    const n = Number(m[1]);
    const unit = m[2][0] === "h" ? 3600 : m[2][0] === "d" ? DAY : 7 * DAY;
    return { horizon: m[0], deadlineTs: Math.ceil((postedAt + n * unit) / 3600) * 3600 };
  }
  if ((m = t.match(/\b(today|tonight)\b/))) return { horizon: m[0], deadlineTs: endOfDay(postedAt) };
  if ((m = t.match(/\btomorrow\b/))) return { horizon: m[0], deadlineTs: endOfDay(postedAt + DAY) };
  if ((m = t.match(/\b(this|by the) (week|weekend)\b|\bby (the )?weekend\b/))) {
    const dow = new Date(postedAt * 1000).getUTCDay();
    return { horizon: m[0], deadlineTs: endOfDay(postedAt + ((7 - dow) % 7) * DAY) };
  }
  if ((m = t.match(/\bnext week\b/))) {
    const dow = new Date(postedAt * 1000).getUTCDay();
    return { horizon: m[0], deadlineTs: endOfDay(postedAt + (((7 - dow) % 7) + 7) * DAY) };
  }
  if ((m = t.match(/\b(by|before|on) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
    const want = DAYS.indexOf(m[2]);
    const dow = new Date(postedAt * 1000).getUTCDay();
    return { horizon: m[0], deadlineTs: endOfDay(postedAt + (((want - dow + 7) % 7) || 7) * DAY) };
  }
  if ((m = t.match(new RegExp(String.raw`\b(?:by|before|on) (${MONTHS.join("|")})[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b`)))) {
    const d = new Date(postedAt * 1000);
    let ts = Date.UTC(d.getUTCFullYear(), MONTHS.indexOf(m[1]), Number(m[2])) / 1000;
    if (ts < postedAt - DAY) ts = Date.UTC(d.getUTCFullYear() + 1, MONTHS.indexOf(m[1]), Number(m[2])) / 1000;
    return { horizon: m[0], deadlineTs: endOfDay(ts) };
  }
  if ((m = t.match(/\b(this month|end of (the )?month)\b/))) {
    const d = new Date(postedAt * 1000);
    return { horizon: m[0], deadlineTs: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000 };
  }
  if ((m = t.match(/\b(eoy|end of (?:the )?year|by (?:the end of )?(20\d\d))\b/))) {
    // The year written in the post, else the year it was posted; a year already over moves on.
    let year = m[2] ? Number(m[2]) : new Date(postedAt * 1000).getUTCFullYear();
    if (Date.UTC(year, 11, 31) / 1000 < postedAt - DAY) year += 1;
    return { horizon: m[0], deadlineTs: endOfDay(Date.UTC(year, 11, 31) / 1000) };
  }
  return null;
}

/** The coin a post is about: its first $cashtag, else the first plainly named major. */
function assetOf(text: string): string | null {
  const tag = text.match(/\$([A-Za-z][A-Za-z0-9]{1,9})\b/);
  if (tag) return NAMED[tag[1].toUpperCase()] ?? tag[1].toUpperCase();
  for (const w of text.toUpperCase().match(/\b[A-Z]{3,8}\b/g) ?? []) if (NAMED[w]) return NAMED[w];
  return null;
}

export function parseCall(text: string, postedAt: number): ParsedCall | null {
  const asset = assetOf(text);
  if (!asset) return null;
  const m = text.match(CALL);
  if (!m || m.index === undefined) return null;
  if (NOT_PRICE.test(text.slice(m.index + m[0].length))) return null;
  // "crashed to $41K", "rose to 3,000": a report of what happened, not a call.
  if (REPORTED.test(text.slice(Math.max(0, m.index - 24), m.index))) return null;
  const unit = (m[4] ?? "").trim().toLowerCase();
  const target = Number(m[3].replace(/,/g, "")) * (unit === "k" ? 1e3 : unit === "m" ? 1e6 : 1);
  if (!(target > 0)) return null;
  const word = (m[1] ?? m[2]).toLowerCase();
  const h = horizonOf(text, postedAt);
  return {
    asset,
    target,
    // "Above 120" says which side even when 120 is under the price; plain targets get it from the price.
    direction: DOWN.test(word) ? "down" : LINE.test(word) ? "up" : null,
    style: LINE.test(word) ? "line" : "touch",
    horizon: h?.horizon ?? null,
    deadlineTs: h?.deadlineTs ?? null,
  };
}
