import { cached, chQuery, pg } from "@backtake/db";
import { HOUSE_WALLET } from "@backtake/shared";

/** How many recent trades the ticker shows. */
const LIMIT = 30;

export interface FeedItem {
  /** One row per instruction ("signature:index"): a transaction can hold several trades. */
  id: string;
  sig: string;
  ts: number;
  takeId: number;
  kind: "order" | "buy" | "sell";
  action: "back" | "fade" | null;
  usdc: number;
  wallet: string;
  handle: string;
  asset: string;
}

/**
 * Public: the latest orders, buys and sells across every listed market, newest first, for the live
 * ticker. Hidden markets (tests, misquoted listings) are left out. Cached for a second: every
 * open tab refetches when the projector announces a trade.
 */
export async function GET() {
  const feed = await cached("api:feed", 1, async (): Promise<FeedItem[]> => {
    const markets = await pg()`SELECT take_id, creator_handle, asset, take_id IN (SELECT take_id FROM hidden_markets) AS hidden FROM markets`;
    const listed = new Map<number, { handle: string; asset: string }>(
      markets.filter((m: any) => !m.hidden).map((m: any) => [Number(m.take_id), { handle: m.creator_handle, asset: m.asset }]),
    );
    // Only listed markets are read, so hidden test markets and takes not yet in Postgres cannot
    // fill the window.
    const rows = await chQuery<{ id: string; signature: string; ts: number; take_id: number; kind: string; action: string | null; usdc: number; wallet: string }>(
      `SELECT id, signature, toUnixTimestamp(ts) AS ts, take_id, kind, action, usdc / 1e6 AS usdc, wallet
       FROM market_events FINAL
       WHERE kind IN ('order', 'buy', 'sell') AND wallet IS NOT NULL AND wallet != {house:String} AND take_id IN {listed:Array(UInt64)}
       ORDER BY slot DESC, id DESC LIMIT {limit:UInt32}`,
      { listed: [...listed.keys()], house: HOUSE_WALLET, limit: LIMIT },
    );
    const out: FeedItem[] = [];
    for (const r of rows) {
      const m = listed.get(Number(r.take_id))!;
      out.push({
        id: r.id,
        sig: r.signature,
        ts: Number(r.ts),
        takeId: Number(r.take_id),
        kind: r.kind as FeedItem["kind"],
        action: r.action === "back" || r.action === "fade" ? r.action : null,
        usdc: Number(r.usdc),
        wallet: r.wallet,
        handle: m.handle,
        asset: m.asset,
      });
    }
    return out;
  });
  return Response.json({ feed }, { headers: { "cache-control": "no-store" } });
}
