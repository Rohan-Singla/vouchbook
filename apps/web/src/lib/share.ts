"use client";
import { pct, shortTime, usd } from "./format";
import { backOdds, type Take } from "./takes";

/** An X compose link. The market URL unfurls into its share image. */
export function xIntent(text: string, path: string): string {
  const url = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}

const call = (t: Take) => `${t.asset} ${t.creatorSide === "yes" ? "above" : "at or below"} ${usd(t.threshold)} by ${shortTime(t.deadlineTs)}`;

/** The market itself: what was called and where the odds stand. */
export function marketText(t: Take): string {
  const odds = backOdds(t);
  if (t.resolution) {
    const right = t.resolution.outcome === t.creatorSide;
    return `@${t.handle} called ${call(t)}. It resolved at ${usd(t.resolution.observed)}: ${right ? "called it" : "missed"}.`;
  }
  const where = odds === null ? "No orders yet." : `The market gives it ${pct(odds)}.`;
  return `@${t.handle} says ${call(t)}. ${where} Back or fade:`;
}

/** After an order or a trade. */
export function tradeText(t: Take, action: "back" | "fade", amount: number): string {
  return action === "back"
    ? `I'm backing @${t.handle} with ${amount}: ${call(t)}. Fade me:`
    : `I'm fading @${t.handle} with ${amount}. ${call(t)}? Not happening. Back them if you dare:`;
}

/** After collecting winnings. */
export function winText(t: Take): string {
  return t.resolution?.outcome === t.creatorSide
    ? `Backed @${t.handle} on ${t.asset} and got paid. Receipt:`
    : `Faded @${t.handle} on ${t.asset} and got paid. Receipt:`;
}
