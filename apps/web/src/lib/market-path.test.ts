import { describe, expect, test } from "bun:test";
import { idOfSlug, marketPath } from "./market-path";
import type { Take } from "./takes";

// 31 Dec 2026, 23:00 UTC.
const DEC_31 = Date.UTC(2026, 11, 31, 23) / 1000;
const take = (t: Partial<Take>) => ({ id: 39, handle: "Zaynnode", asset: "SOL", kind: "hit-high", threshold: { mantissa: 160n, expo: 0 }, upper: null, deadlineTs: DEC_31, ...t }) as unknown as Take;

describe("marketPath", () => {
  test("reads like the market", () => {
    expect(marketPath(take({}))).toBe("/m/39-zaynnode-sol-hits-160-by-dec-31");
    expect(marketPath(take({ kind: "hit-low", threshold: { mantissa: 42780n, expo: 0 } } as Partial<Take>))).toBe("/m/39-zaynnode-sol-drops-to-42780-by-dec-31");
    expect(marketPath(take({ kind: "range", threshold: { mantissa: 1380n, expo: 0 }, upper: { mantissa: 15n, expo: 2 } } as Partial<Take>))).toBe("/m/39-zaynnode-sol-1380-to-1500-dec-31");
  });
  test("an id alone", () => {
    expect(marketPath(7)).toBe("/m/7");
  });
});

describe("idOfSlug", () => {
  test("the id at the front, nothing else", () => {
    expect(idOfSlug("39-zaynnode-sol-hits-160-by-dec-31")).toBe(39);
    expect(idOfSlug("39")).toBe(39);
    expect(idOfSlug("39abc")).toBeNaN();
    expect(idOfSlug("zaynnode-39")).toBeNaN();
    expect(idOfSlug("99999999999999999999")).toBeNaN();
  });
});
