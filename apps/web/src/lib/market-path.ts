import { formatPrice, relativeSymbols } from "@backtake/shared";
import type { Take } from "./takes";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "dec-31", in UTC like every deadline on the site. */
function day(ts: number) {
  const d = new Date(ts * 1000);
  return `${MONTHS[d.getUTCMonth()]}-${d.getUTCDate()}`;
}

/** The words after the id: "zaynnode-sol-hits-160-by-dec-31". Only for reading; the id finds the market. */
export function marketSlug(t: Take): string {
  const line = formatPrice(t.threshold);
  const by = day(t.deadlineTs);
  let words: string;
  switch (t.kind) {
    case "below":
      words = `${t.asset} below ${line} ${by}`;
      break;
    case "range":
      words = `${t.asset} ${line} to ${formatPrice(t.upper ?? t.threshold)} ${by}`;
      break;
    case "hit-high":
      words = `${t.asset} hits ${line} by ${by}`;
      break;
    case "hit-low":
      words = `${t.asset} drops to ${line} by ${by}`;
      break;
    case "outperform": {
      const { a, b } = relativeSymbols(t.asset);
      words = `${a} vs ${b} ${by}`;
      break;
    }
    case "fear-greed":
      words = `fear greed above ${line} ${by}`;
      break;
    case "long":
    case "short":
      words = `${t.asset} ${t.kind} tp ${line} sl ${formatPrice(t.stop ?? t.threshold)} ${by}`;
      break;
    default:
      words = `${t.asset} above ${line} ${by}`;
  }
  return `${t.handle} ${words}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80)
    .replace(/-$/, "");
}

/** A market's page. Pass the market for the readable URL; an id alone also works and is filled in on load. */
export function marketPath(t: Take | number): string {
  return typeof t === "number" ? `/m/${t}` : `/m/${t.id}-${marketSlug(t)}`;
}

/** The id at the front of a /m/ path segment: "39-zaynnode-sol..." or plain "39". */
export function idOfSlug(slug: string): number {
  const m = /^(\d+)(?:-|$)/.exec(decodeURIComponent(slug));
  const id = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(id) ? id : NaN;
}
