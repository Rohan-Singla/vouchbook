import { cached, pg } from "@backtake/db";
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
    return Response.json({ market: toMarket(row) }, { headers: { "cache-control": "no-store" } });
  }
  // Every viewer polls this; two seconds of sharing turns N reads into one.
  const markets = await cached("api:markets", 2, async () =>
    (await pg()`SELECT take_id, take_pda, terms, vault, market, exchange, yes_price, back_total, fade_total FROM markets ORDER BY take_id DESC`).map(toMarket),
  );
  return Response.json({ markets }, { headers: { "cache-control": "no-store" } });
}

const toMarket = (r: any) => ({
  id: Number(r.take_id),
  pda: r.take_pda,
  take: r.terms,
  vault: r.vault,
  exchange: r.exchange,
  market: r.market,
  yesPrice: r.yes_price,
  backTotal: r.back_total,
  fadeTotal: r.fade_total,
});

