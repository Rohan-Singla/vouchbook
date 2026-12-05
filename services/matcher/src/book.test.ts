import { describe, expect, test } from "bun:test";
import { Book, takerPrice, type BookOrder } from "./book";

let seq = 0;
const o = (owner: string, side: "buy" | "sell", outcome: "yes" | "no", priceBps: number, shares: number): BookOrder => ({
  owner,
  nonce: String(++seq),
  side,
  outcome,
  priceBps,
  size: shares,
  remaining: shares,
  expiry: 2e9,
  seq,
});

describe("live matching", () => {
  test("buy Yes meets sell Yes at the maker's price", () => {
    const b = new Book();
    b.take(o("a", "sell", "yes", 6000, 10));
    const [m, ...rest] = b.take(o("b", "buy", "yes", 6500, 4));
    expect(rest).toHaveLength(0);
    expect(m).toMatchObject({ kind: "normal", size: 4, yesPriceBps: 6000 });
    expect(b.asks[0].remaining).toBe(6);
    expect(b.bids).toHaveLength(0);
  });

  test("buy Yes meets buy No: a mint, priced so both sides pay 1 together", () => {
    const b = new Book();
    b.take(o("a", "buy", "no", 4500, 10)); // an ask at Yes 0.55
    const [m] = b.take(o("b", "buy", "yes", 6000, 10));
    expect(m).toMatchObject({ kind: "mint", size: 10, yesPriceBps: 5500 });
    expect(takerPrice(m)).toBe(5500);
  });

  test("sell No meets sell Yes: a merge", () => {
    const b = new Book();
    b.take(o("a", "sell", "yes", 6000, 5)); // ask at 0.60
    const [m] = b.take(o("b", "sell", "no", 3500, 5)); // bid at 0.65
    expect(m).toMatchObject({ kind: "merge", yesPriceBps: 6000 });
    expect(takerPrice(m)).toBe(4000); // the No seller gets 0.40, above its 0.35 limit
  });

  test("sell No meets buy No: a normal trade on No", () => {
    const b = new Book();
    b.take(o("a", "buy", "no", 4000, 5)); // ask at Yes 0.60
    const [m] = b.take(o("b", "sell", "no", 3800, 5)); // bid at Yes 0.62
    expect(m).toMatchObject({ kind: "normal", yesPriceBps: 6000 });
    expect(takerPrice(m)).toBe(4000);
  });

  test("price then time priority, across several levels; no cross rests", () => {
    const b = new Book();
    b.take(o("a", "sell", "yes", 6100, 3));
    b.take(o("c", "sell", "yes", 6000, 2));
    b.take(o("d", "sell", "yes", 6000, 2));
    const ms = b.take(o("b", "buy", "yes", 6100, 6));
    expect(ms.map((m) => [m.maker.owner, m.size, m.yesPriceBps])).toEqual([["c", 2, 6000], ["d", 2, 6000], ["a", 2, 6100]]);
    expect(b.take(o("e", "buy", "yes", 5000, 1))).toHaveLength(0);
    expect(b.levels().bids).toEqual([{ yesPriceBps: 5000, size: 1, orders: 1 }]);
  });

  test("never matches an owner with itself", () => {
    const b = new Book();
    b.take(o("a", "sell", "yes", 6000, 5));
    b.take(o("x", "sell", "yes", 6100, 5));
    const ms = b.take(o("a", "buy", "yes", 6500, 5));
    expect(ms.map((m) => m.maker.owner)).toEqual(["x"]);
  });
});

describe("opening auction", () => {
  test("one price for everyone, maximising matched volume", () => {
    const b = new Book();
    b.add(o("y1", "buy", "yes", 6000, 10));
    b.add(o("y2", "buy", "yes", 5000, 10));
    b.add(o("n1", "buy", "no", 5500, 8)); // ask at 0.45
    b.add(o("n2", "buy", "no", 4200, 8)); // ask at 0.58
    const r = b.auction()!;
    expect(r.matches.reduce((s, m) => s + m.size, 0)).toBe(10);
    for (const m of r.matches) expect(m.kind).toBe("mint");
    expect(r.yesPriceBps).toBeGreaterThanOrEqual(4500);
    expect(r.yesPriceBps).toBeLessThanOrEqual(6000);
    // Every fill respects both limits.
    for (const m of r.matches) {
      expect(m.taker.priceBps).toBeGreaterThanOrEqual(r.yesPriceBps);
      expect(m.maker.priceBps).toBeGreaterThanOrEqual(10_000 - r.yesPriceBps);
    }
  });

  test("no overlap means no auction", () => {
    const b = new Book();
    b.add(o("y", "buy", "yes", 4000, 10));
    b.add(o("n", "buy", "no", 4000, 10)); // ask at 0.60
    expect(b.auction()).toBeNull();
  });

  test("ties settle in the middle of the range", () => {
    const b = new Book();
    b.add(o("y", "buy", "yes", 7000, 10));
    b.add(o("n", "buy", "no", 7000, 10)); // ask at 0.30
    expect(b.clearing()).toEqual({ yesPriceBps: 5000, volume: 10 });
  });
});
