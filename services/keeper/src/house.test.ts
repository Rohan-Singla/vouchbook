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

describe("chanceHighFirst against the reflection estimate", () => {
  // With the other level far away, reaching a near level is the one-barrier touch: 2 * (1 - N(d)).
  const cdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
  function erf(x: number) {
    const t = 1 / (1 + 0.3275911 * Math.abs(x));
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return x >= 0 ? y : -y;
  }
  test("a near level with a far stop and little time", () => {
    const variance = 0.8 ** 2 * (600 / (365 * 86400));
    const touch = 2 * (1 - cdf(Math.log(100.5 / 100) / Math.sqrt(variance)));
    expect(chanceHighFirst(100, 100.5, 50, variance)).toBeCloseTo(touch, 1);
  });
  test("almost no time left means almost no chance, however close", () => {
    expect(chanceHighFirst(100, 100.01, 90, 1e-12)).toBeLessThan(0.01);
  });
  test("it stays cheap", () => {
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) chanceHighFirst(100, 130, 80, 0.05);
    expect((performance.now() - t0) / 5).toBeLessThan(50);
  });
});
