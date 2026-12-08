import { describe, expect, test } from "bun:test";
import { horizonOf, parseCall } from "./call-parse";

// Monday 7 Dec 2026, 12:00 UTC.
const AT = Date.UTC(2026, 11, 7, 12) / 1000;

describe("parseCall", () => {
  test("cashtag and a target", () => {
    expect(parseCall("$SOL to 300 by Friday. Screenshot this.", AT)).toMatchObject({ asset: "SOL", target: 300, style: "touch", horizon: "by friday" });
  });
  test("plain name, k suffix and a line", () => {
    expect(parseCall("Bitcoin closes above 120k this week", AT)).toMatchObject({ asset: "BTC", target: 120_000, style: "line" });
  });
  test("drop words read as down", () => {
    expect(parseCall("$ETH dumps to $2,800 tomorrow", AT)).toMatchObject({ asset: "ETH", target: 2800, direction: "down" });
  });
  test("percentages and multipliers are not prices", () => {
    expect(parseCall("$WIF to 10x easy", AT)).toBeNull();
    expect(parseCall("$HYPE to $11B by summer", AT)).toBeNull();
    expect(parseCall("$JUP up 20% today", AT)).toBeNull();
  });
  test("a report of what happened is not a call", () => {
    expect(parseCall("Bitcoin crashed to $41.2K, its lowest since January", AT)).toBeNull();
    expect(parseCall("$SOL rose to 250 overnight", AT)).toBeNull();
  });
  test("no coin, no call", () => {
    expect(parseCall("GM fam, target 100 followers", AT)).toBeNull();
  });
});

describe("horizonOf", () => {
  test("today ends at the next 00:00 UTC", () => {
    expect(horizonOf("pump today", AT)?.deadlineTs).toBe(Date.UTC(2026, 11, 8) / 1000);
  });
  test("by Friday is the end of the coming Friday", () => {
    expect(horizonOf("by friday", AT)?.deadlineTs).toBe(Date.UTC(2026, 11, 12) / 1000);
  });
  test("in 4 hours", () => {
    expect(horizonOf("in 4 hours", AT)?.deadlineTs).toBe(AT + 4 * 3600);
  });
  test("a date", () => {
    expect(horizonOf("before Dec 25th", AT)?.deadlineTs).toBe(Date.UTC(2026, 11, 26) / 1000);
  });
  test("a year written in the post", () => {
    expect(horizonOf("BTC to 200k by 2027", AT)?.deadlineTs).toBe(Date.UTC(2028, 0, 1) / 1000);
    expect(horizonOf("eoy", Date.UTC(2026, 11, 31, 12) / 1000)?.deadlineTs).toBe(Date.UTC(2027, 0, 1) / 1000);
  });
});

describe("multiples and percentages are not prices", () => {
  test("decimals before x or %", () => {
    expect(parseCall("$JUP going to 1.5x from here", AT)).toBeNull();
    expect(parseCall("$SOL to 4.5% dominance", AT)).toBeNull();
  });
  test("a price at the end of a sentence still counts", () => {
    expect(parseCall("$SOL to $100. Easy", AT)?.target).toBe(100);
    expect(parseCall("$JUP to 1.25 soon", AT)?.target).toBe(1.25);
  });
  test("thousands before x or %", () => {
    expect(parseCall("$SOL to 1,500% gains", AT)).toBeNull();
    expect(parseCall("$BTC to 100,000 soon", AT)?.target).toBe(100000);
  });
});

describe("month horizons", () => {
  test("this month and end of the month", () => {
    expect(horizonOf("SOL to 300 this month", AT)?.deadlineTs).toBe(Date.UTC(2027, 0, 1) / 1000);
    expect(horizonOf("by end of the month", AT)?.deadlineTs).toBe(Date.UTC(2027, 0, 1) / 1000);
  });
});

describe("sides and symbols", () => {
  test("> and < parse with or without a space", () => {
    expect(parseCall("$SOL > 200 by friday", AT)).toMatchObject({ target: 200, direction: "up", style: "line" });
    expect(parseCall("$SOL >200 soon", AT)?.target).toBe(200);
  });
  test("a line word keeps the creator's side", () => {
    expect(parseCall("$SOL holds above 120 this week", AT)).toMatchObject({ direction: "up", style: "line" });
  });
  test("retest takes its side from the price", () => {
    expect(parseCall("$SOL retest 190 this week", AT)?.direction).toBeNull();
  });
});

describe("labels, arrows and averages are not targets", () => {
  test("tp1 is a label", () => {
    expect(parseCall("$BTC tp1 105k tp2 110k", AT)?.target).not.toBe(1);
  });
  test("moving averages", () => {
    expect(parseCall("$SOL holding above 200 MA", AT)).toBeNull();
    expect(parseCall("$SOL above 200dma", AT)).toBeNull();
  });
  test("an arrow is not a line", () => {
    expect(parseCall("$SOL -> 300 this week", AT)?.style).not.toBe("line");
    expect(parseCall("$SOL < 100 soon", AT)).toMatchObject({ direction: "down", style: "line" });
  });
});
