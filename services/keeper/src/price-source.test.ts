import { describe, expect, test } from "bun:test";
import { parsePrice, priceFromNumber, priceGt } from "@backtake/shared";
import { firstTouch } from "./price-source";

// [ts, open, high, low, close]
const c = (high: number, low: number, close = (high + low) / 2): number[] => [0, close, high, low, close];
const P = parsePrice;

describe("firstTouch", () => {
  test("a long that reaches its take profit first records the high", () => {
    expect(firstTouch([c(60, 58), c(66, 59), c(60, 50)], "long", P("65"), P("54"))).toEqual({ kind: "tp", value: 66, index: 1 });
  });
  test("a long stopped out first records the low, below the take profit", () => {
    expect(firstTouch([c(60, 53), c(70, 60)], "long", P("65"), P("54"))).toEqual({ kind: "stop", value: 53, index: 0 });
  });
  test("neither level records the last close", () => {
    expect(firstTouch([c(60, 58, 59), c(61, 57, 60.5)], "long", P("65"), P("54"))).toEqual({ kind: "neither", value: 60.5, index: 1 });
  });
  test("levels are strict: exactly at the take profit or the stop is not a touch", () => {
    expect(firstTouch([c(65, 54, 60)], "long", P("65"), P("54"))?.kind).toBe("neither");
  });
  test("one candle crossing both cannot be ordered", () => {
    expect(firstTouch([c(60, 58), c(66, 53)], "long", P("65"), P("54"))).toEqual({ kind: "both", index: 1 });
  });
  test("a short mirrors it", () => {
    expect(firstTouch([c(1400, 1300), c(1390, 1100)], "short", P("1110"), P("1500"))).toEqual({ kind: "tp", value: 1100, index: 1 });
    expect(firstTouch([c(1510, 1300)], "short", P("1110"), P("1500"))).toEqual({ kind: "stop", value: 1510, index: 0 });
  });
  test("a wick past the line only below the 10th significant digit is not a touch", () => {
    expect(firstTouch([c(65.0000000001, 60)], "long", P("65"), P("54"))?.kind).toBe("neither");
  });
  test("tiny prices: what is decided is what the chain records", () => {
    // Below 1e-6 priceFromNumber keeps more digits; a "neither" must not record past the take profit.
    const tp = P("0.0000005");
    const r = firstTouch([c(5.00000000003e-7, 4.5e-7, 5.00000000003e-7)], "long", tp, P("0.0000004"));
    if (r?.kind === "tp") expect(priceGt(priceFromNumber(r.value), tp)).toBe(true);
    else if (r && r.kind !== "both") expect(priceGt(priceFromNumber(r.value), tp)).toBe(false);
    expect(r?.kind).toBe("tp");
  });
  test("no candles is no observation", () => {
    expect(firstTouch([], "long", P("65"), P("54"))).toBeNull();
  });
});

describe("firstTouch with bad data", () => {
  test("a close outside its own candle is held inside the range, so it cannot pass the take profit", () => {
    const r = firstTouch([[0, 60, 64, 58, 66]], "long", P("65"), P("54"));
    expect(r).toEqual({ kind: "neither", value: 64, index: 0 });
  });
  test("one bad field does not hide a touch on another field", () => {
    // Low 52 is below the stop although the close is missing; a later take profit must not win.
    expect(firstTouch([[0, 56, 57, 52, NaN], c(66, 60)], "long", P("65"), P("54"))).toEqual({ kind: "stop", value: 52, index: 0 });
  });
  test("a zero or infinite price is never a touch, and an unbounded close is not used", () => {
    expect(firstTouch([[0, 60, Infinity, 0, 60]], "long", P("65"), P("54"))).toBeNull();
    expect(firstTouch([c(60, 58, 59), [0, 60, Infinity, 0, 60]], "long", P("65"), P("54"))).toEqual({ kind: "neither", value: 59, index: 0 });
  });
  test("a missing high cannot let the close pass the take profit (round 4 regression)", () => {
    expect(firstTouch([[0, 60, NaN, 58, 66]], "long", P("65"), P("54"))).toBeNull();
    expect(firstTouch([[0, 1200, 1300, 0, 1050]], "short", P("1110"), P("1500"))).toBeNull();
  });
});

describe("firstTouch at tiny prices", () => {
  test("a wick past a level under 1e-11 only by float noise is not a touch the chain would miss", () => {
    const tp = P("0.0000000000012");
    const r = firstTouch([c(1.2e-12 * (1 + 3e-9), 1.1e-12, 1.15e-12)], "long", tp, P("0.000000000001"));
    if (r?.kind === "tp") expect(priceGt(priceFromNumber(r.value), tp)).toBe(true);
    else expect(r?.kind).toBe("neither");
  });
});
