import { cached, chQuery, pg } from "@backtake/db";
import { bad, query } from "../lib/http";

/**
 * Every market (or ?id= one) as the projector stores it: the decoded take and exchange market
 * accounts, big integers as strings and keys as base58, plus the price and stakes. The web app rebuilds its Take
 * objects from these, so browsers read the chain only for their own wallet.
 */
export async function GET(req: Request) {
  const raw = query(req).get("id");
  if (raw !== null) {
    const id = Number(raw);
    if (!Number.isInteger(id) || id < 0) return bad("bad market id");
    const [row] = await pg()`SELECT take_id, take_pda, terms, vault, market, exchange, yes_price, back_total, fade_total FROM markets WHERE take_id = ${id}`;
    if (!row) return bad("no such market", 404);
    return Response.json({ market: toMarket(row, await traded()) }, { headers: { "cache-control": "no-store" } });
  }
  // Every viewer polls this; two seconds of sharing turns N reads into one.
  const markets = await cached("api:markets", 2, async () => {
    const t = await traded();
    return (await pg()`SELECT take_id, take_pda, terms, vault, market, exchange, yes_price, back_total, fade_total FROM markets ORDER BY take_id DESC`).map((r: any) => toMarket(r, t));
  });
  return Response.json({ markets }, { headers: { "cache-control": "no-store" } });
}

const toMarket = (r: any, t: Record<string, number>) => ({
  id: Number(r.take_id),
  pda: r.take_pda,
  take: r.terms,
  vault: r.vault,
  exchange: r.exchange,
  market: r.market,
  yesPrice: r.yes_price,
  backTotal: r.back_total,
  fadeTotal: r.fade_total,
  traded: t[String(r.take_id)] ?? 0,
});

/**
 * mUSDC of live trading (buys and sells, not pre-market orders) per market: the volume pm-AMM's
 * fee applies to, and so the base of the creator fee. Without ClickHouse it reads as none.
 */
const traded = () =>
  cached("api:traded", 10, async (): Promise<Record<string, number>> => {
    try {
      const rows = await chQuery<{ take_id: string; traded: number }>(
        `SELECT take_id, sum(usdc) / 1e6 AS traded FROM market_events FINAL WHERE kind IN ('buy', 'sell') GROUP BY take_id`,
      );
      return Object.fromEntries(rows.map((r) => [String(r.take_id), Number(r.traded)]));
    } catch {
      return {};
    }
  });
