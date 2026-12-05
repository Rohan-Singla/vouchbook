import { chQuery } from "@backtake/db";
import { PublicKey } from "@solana/web3.js";
import { bad, query } from "../lib/http";

/** ?wallet= → mUSDC the wallet paid into and got back from each market, from its full history. */
export async function GET(req: Request) {
  let wallet: string;
  try {
    wallet = new PublicKey(query(req).get("wallet") ?? "").toBase58();
  } catch {
    return bad("bad wallet");
  }
  const rows = await chQuery<{ takeId: number; spent: number; received: number; txs: number; lastTs: number }>(
    `SELECT take_id AS takeId,
            sumIf(usdc, kind IN ('order', 'buy')) / 1e6 AS spent,
            sumIf(usdc, kind IN ('sell', 'redeem', 'claim', 'refund')) / 1e6 AS received,
            uniqExact(signature) AS txs,
            toUnixTimestamp(max(ts)) AS lastTs
     FROM market_events FINAL WHERE wallet = {wallet:String} GROUP BY take_id`,
    { wallet },
  );
  return Response.json(
    { flows: rows.map((r) => ({ takeId: Number(r.takeId), spent: Number(r.spent), received: Number(r.received), txs: Number(r.txs), lastTs: Number(r.lastTs) })) },
    { headers: { "cache-control": "no-store" } },
  );
}
