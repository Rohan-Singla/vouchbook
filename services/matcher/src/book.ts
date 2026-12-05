/**
 * One market's order book, in memory. Pure: no I/O, so it is unit-tested on its own.
 *
 * Every order sits in a single book priced in Yes. Buying Yes at p and selling No at q are both
 * bids (at p and at 1 - q); selling Yes at p and buying No at q are both asks. Any bid that meets
 * an ask is a valid on-chain match: buy Yes with sell Yes or sell No with buy No is a normal trade,
 * buy Yes with buy No mints a pair, and sell No with sell Yes merges one. So Yes and No traders
 * share one pool of liquidity, as on Polymarket.
 */
import { BPS, type OrderSide, type Outcome } from "@backtake/shared";

export interface BookOrder {
  owner: string;
  nonce: string;
  side: OrderSide;
  outcome: Outcome;
  priceBps: number;
  size: number;
  remaining: number;
  expiry: number;
  /** Time priority: lower is earlier. */
  seq: number;
}

export type MatchKind = "normal" | "mint" | "merge";

export interface Match {
  taker: BookOrder;
  maker: BookOrder;
  size: number;
  /** Execution price of Yes; the taker's outcome price is this or its complement. */
  yesPriceBps: number;
  kind: MatchKind;
}

export const isBid = (o: Pick<BookOrder, "side" | "outcome">) => (o.side === "buy") === (o.outcome === "yes");
/** The order's limit expressed as a Yes price. */
export const yesPx = (o: Pick<BookOrder, "outcome" | "priceBps">) => (o.outcome === "yes" ? o.priceBps : BPS - o.priceBps);
/** Price of the taker's own outcome, as `settle_match` takes it. */
export const takerPrice = (m: Pick<Match, "taker" | "yesPriceBps">) => (m.taker.outcome === "yes" ? m.yesPriceBps : BPS - m.yesPriceBps);

export function kindOf(a: Pick<BookOrder, "side" | "outcome">, b: Pick<BookOrder, "side" | "outcome">): MatchKind {
  if (a.outcome === b.outcome) return "normal";
  return a.side === "buy" ? "mint" : "merge";
}

const bidOrder = (a: BookOrder, b: BookOrder) => yesPx(b) - yesPx(a) || a.seq - b.seq;
const askOrder = (a: BookOrder, b: BookOrder) => yesPx(a) - yesPx(b) || a.seq - b.seq;

export class Book {
  bids: BookOrder[] = [];
  asks: BookOrder[] = [];

  add(o: BookOrder) {
    const list = isBid(o) ? this.bids : this.asks;
    list.push(o);
    list.sort(isBid(o) ? bidOrder : askOrder);
  }

  remove(owner: string, nonce: string): BookOrder | null {
    for (const list of [this.bids, this.asks]) {
      const i = list.findIndex((o) => o.owner === owner && o.nonce === nonce);
      if (i >= 0) return list.splice(i, 1)[0];
    }
    return null;
  }

  all() {
    return [...this.bids, ...this.asks];
  }

  /** Drops orders that expire before `at`; returns them. */
  expire(at: number): BookOrder[] {
    const gone = this.all().filter((o) => o.expiry <= at);
    for (const o of gone) this.remove(o.owner, o.nonce);
    return gone;
  }

  /**
   * Match an incoming order against the resting side at the makers' prices (price-time
   * priority), then rest what is left unless `restRemainder` is false. A maker of the same owner
   * is skipped, since the program refuses self-trades.
   */
  take(o: BookOrder, restRemainder = true): Match[] {
    const out: Match[] = [];
    const bid = isBid(o);
    const resting = bid ? this.asks : this.bids;
    const crosses = (m: BookOrder) => (bid ? yesPx(o) >= yesPx(m) : yesPx(o) <= yesPx(m));
    for (let i = 0; i < resting.length && o.remaining > 0; ) {
      const m = resting[i];
      if (!crosses(m)) break;
      if (m.owner === o.owner) {
        i++;
        continue;
      }
      const size = Math.min(o.remaining, m.remaining);
      out.push({ taker: o, maker: m, size, yesPriceBps: yesPx(m), kind: kindOf(o, m) });
      o.remaining -= size;
      m.remaining -= size;
      if (m.remaining === 0) resting.splice(i, 1);
      else i++;
    }
    if (o.remaining > 0 && restRemainder) this.add(o);
    return out;
  }

  /**
   * The opening auction: the one Yes price that matches the most, and the volume it matches.
   * Only buys exist before the market opens (bids buy Yes, asks buy No). Ties go to the price
   * that leaves the least unmatched, then to the middle of the tied range.
   */
  clearing(): { yesPriceBps: number; volume: number } | null {
    const prices = [...new Set(this.all().map(yesPx))].sort((a, b) => a - b);
    let best: { p: number; vol: number; imbalance: number }[] = [];
    for (const p of prices) {
      const demand = this.bids.filter((b) => yesPx(b) >= p).reduce((s, b) => s + b.remaining, 0);
      const supply = this.asks.filter((a) => yesPx(a) <= p).reduce((s, a) => s + a.remaining, 0);
      const vol = Math.min(demand, supply);
      if (vol === 0) continue;
      const imbalance = Math.abs(demand - supply);
      const top = best[0];
      if (!top || vol > top.vol || (vol === top.vol && imbalance < top.imbalance)) best = [{ p, vol, imbalance }];
      else if (vol === top.vol && imbalance === top.imbalance) best.push({ p, vol, imbalance });
    }
    if (!best.length) return null;
    const mid = Math.round((best[0].p + best[best.length - 1].p) / 2);
    return { yesPriceBps: mid, volume: best[0].vol };
  }

  /** Run the auction: every crossing order fills at the clearing price, best prices first. */
  auction(): { yesPriceBps: number; matches: Match[] } | null {
    const c = this.clearing();
    if (!c) return null;
    const p = c.yesPriceBps;
    const bids = this.bids.filter((b) => yesPx(b) >= p);
    const asks = this.asks.filter((a) => yesPx(a) <= p);
    const matches: Match[] = [];
    let left = c.volume;
    let i = 0;
    let j = 0;
    while (left > 0 && i < bids.length && j < asks.length) {
      const b = bids[i];
      const a = asks[j];
      if (b.owner === a.owner) {
        // Cannot match itself: try the next ask, and the next bid if none is left.
        const k = asks.findIndex((x, n) => n > j && x.owner !== b.owner && x.remaining > 0);
        if (k < 0) {
          i++;
          continue;
        }
        [asks[j], asks[k]] = [asks[k], asks[j]];
        continue;
      }
      const size = Math.min(b.remaining, a.remaining, left);
      matches.push({ taker: b, maker: a, size, yesPriceBps: p, kind: kindOf(b, a) });
      b.remaining -= size;
      a.remaining -= size;
      left -= size;
      if (b.remaining === 0) i++;
      if (a.remaining === 0) j++;
    }
    this.bids = this.bids.filter((o) => o.remaining > 0);
    this.asks = this.asks.filter((o) => o.remaining > 0);
    return { yesPriceBps: p, matches };
  }

  /** Aggregated levels for display, best first, sizes in shares (micro-units). */
  levels(depth = 12) {
    const agg = (list: BookOrder[]) => {
      const out: { yesPriceBps: number; size: number; orders: number }[] = [];
      for (const o of list) {
        const px = yesPx(o);
        const last = out.at(-1);
        if (last && last.yesPriceBps === px) {
          last.size += o.remaining;
          last.orders++;
        } else out.push({ yesPriceBps: px, size: o.remaining, orders: 1 });
      }
      return out.slice(0, depth);
    };
    return { bids: agg(this.bids), asks: agg(this.asks) };
  }
}
