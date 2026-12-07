import { cached, chQuery, pg } from "@backtake/db";

/** How many recent trades the ticker shows. */
const LIMIT = 30;

export interface FeedItem {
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
 * ticker. Hidden markets (tests, misquoted listings) are left out. Cached for a few seconds: every
 * open tab refetches when the projector announces a trade.
 */
export async function GET() {
  const feed = await cached("api:feed", 3, async (): Promise<FeedItem[]> => {
    const [rows, markets] = await Promise.all([
      chQuery<{ signature: string; ts: number; take_id: number; kind: string; action: string | null; usdc: number; wallet: string }>(
        `SELECT signature, toUnixTimestamp(ts) AS ts, take_id, kind, action, usdc / 1e6 AS usdc, wallet
         FROM market_events FINAL
         WHERE kind IN ('order', 'buy', 'sell') AND wallet IS NOT NULL
         ORDER BY slot DESC, id DESC LIMIT 200`,
        {},
      ),
      pg()`SELECT take_id, creator_handle, asset FROM markets WHERE take_id NOT IN (SELECT take_id FROM hidden_markets)`,
    ]);
    const listed = new Map<number, { handle: string; asset: string }>(
      markets.map((m: any) => [Number(m.take_id), { handle: m.creator_handle, asset: m.asset }]),
    );
    const out: FeedItem[] = [];
    for (const r of rows) {
      const m = listed.get(Number(r.take_id));
      if (!m) continue;
      out.push({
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
      if (out.length === LIMIT) break;
    }
    return out;
  });
  return Response.json({ feed }, { headers: { "cache-control": "no-store" } });
}
