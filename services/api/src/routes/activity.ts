import { chQuery } from "@backtake/db";
import { bad, query } from "../lib/http";

/** ?takeId= → every order, trade, claim and refund on the market, newest first (from ClickHouse). */
export async function GET(req: Request) {
  // Number(null) is 0: a missing id must not read as market #0.
  const takeId = Number(query(req).get("takeId") ?? NaN);
  if (!Number.isInteger(takeId) || takeId < 0) return bad("bad market id");
  const rows = await chQuery<{ signature: string; ts: number; kind: string; wallet: string | null; action: string | null; usdc: number; shares: number; yes_price: number | null }>(
    `SELECT signature, toUnixTimestamp(ts) AS ts, kind, wallet, action, usdc / 1e6 AS usdc, shares / 1e6 AS shares, yes_price
     FROM market_events FINAL WHERE take_id = {takeId:UInt64} ORDER BY slot DESC, id DESC LIMIT 1000`,
    { takeId },
  );
  return Response.json(
    { activity: rows.map(({ signature, yes_price, ...r }) => ({ sig: signature, ...r, ts: Number(r.ts), usdc: Number(r.usdc), shares: Number(r.shares), yesPrice: yes_price === null ? null : Number(yes_price) })) },
    { headers: { "cache-control": "no-store" } },
  );
}
