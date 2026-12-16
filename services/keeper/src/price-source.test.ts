import { describe, expect, test } from "bun:test";
import { firstTouch } from "./price-source";

// [ts, open, high, low, close]
const c = (high: number, low: number, close = (high + low) / 2): number[] => [0, close, high, low, close];

describe("firstTouch", () => {
  test("a long that reaches its take profit first records the high", () => {
    expect(firstTouch([c(60, 58), c(66, 59), c(60, 50)], "long", 65, 54)).toEqual({ kind: "tp", value: 66, index: 1 });
  });
  test("a long stopped out first records the low, below the take profit", () => {
    expect(firstTouch([c(60, 53), c(70, 60)], "long", 65, 54)).toEqual({ kind: "stop", value: 53, index: 0 });
  });
  test("neither level records the last close", () => {
    expect(firstTouch([c(60, 58, 59), c(61, 57, 60.5)], "long", 65, 54)).toEqual({ kind: "neither", value: 60.5, index: 1 });
  });
  test("levels are strict: exactly at the take profit or the stop is not a touch", () => {
    expect(firstTouch([c(65, 54, 60)], "long", 65, 54)?.kind).toBe("neither");
  });
  test("one candle crossing both cannot be ordered", () => {
    expect(firstTouch([c(60, 58), c(66, 53)], "long", 65, 54)).toEqual({ kind: "both", index: 1 });
  });
  test("a short mirrors it", () => {
    expect(firstTouch([c(1400, 1300), c(1390, 1100)], "short", 1110, 1500)).toEqual({ kind: "tp", value: 1100, index: 1 });
    expect(firstTouch([c(1510, 1300)], "short", 1110, 1500)).toEqual({ kind: "stop", value: 1510, index: 0 });
  });
  test("a wick past the line only below the 10th significant digit is not a touch", () => {
    expect(firstTouch([c(65.0000000001, 60)], "long", 65, 54)?.kind).toBe("neither");
  });
  test("no candles is no observation", () => {
    expect(firstTouch([], "long", 65, 54)).toBeNull();
  });
});
