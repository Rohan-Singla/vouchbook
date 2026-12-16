import { describe, expect, test } from "bun:test";
import { chanceHighFirst } from "./house";

describe("chanceHighFirst", () => {
  test("with lots of time it approaches the no-deadline answer, the log distance ratio", () => {
    // ln(100/90) / ln(110/90) = 0.525
    expect(chanceHighFirst(100, 110, 90, 10)).toBeCloseTo(Math.log(100 / 90) / Math.log(110 / 90), 2);
  });
  test("symmetric levels in log space are equally likely to come first", () => {
    const up = chanceHighFirst(100, 120, 100 * (100 / 120), 0.05);
    const down = 1 - chanceHighFirst(1 / 100, 1 / (100 * (100 / 120)), 1 / 120, 0.05) - (1 - 2 * up);
    expect(up).toBeCloseTo(down, 3);
    // With 0.05 of variance, neither level is reached about a fifth of the time.
    expect(up).toBeGreaterThan(0.35);
    expect(up).toBeLessThan(0.45);
  });
  test("little time means little chance of reaching a far level", () => {
    expect(chanceHighFirst(100, 150, 50, 0.0001)).toBeLessThan(0.01);
  });
  test("a level already passed is decided", () => {
    expect(chanceHighFirst(120, 110, 90, 0.01)).toBe(1);
    expect(chanceHighFirst(80, 110, 90, 0.01)).toBe(0);
  });
});
