import { PublicKey } from "@solana/web3.js";
import { cached, chQuery, pg } from "@backtake/db";
import { bad, query } from "../lib/http";
import { traderScores, walletResults } from "../lib/scores";

export interface TraderTrade {
  sig: string;
  wallet: string;
  ts: number;
  takeId: number;
  kind: string;
  action: "back" | "fade" | null;
  usdc: number;
  shares: number;
}

const isWallet = (s: string) => {
  try {
    return new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
};

/**
 * Public: one trader's profile. ?id= is a wallet address, or an X handle (with or without @) that
 * the trader chose to show, which covers every wallet they showed it on. Results on finished
 * markets, rank by P&L, and their latest orders, trades and claims. Hidden markets are left out.
 */
export async function GET(req: Request) {
  const id = (query(req).get("id") ?? "").trim().replace(/^@/, "");
  if (!id || id.length > 64) return bad("missing trader");
  const profile = await cached(`api:trader:${id.toLowerCase()}`, 5, async () => {
    let wallets: string[];
    let name: { handle: string; avatar: string | null } | null = null;
    if (isWallet(id)) {
      wallets = [id];
      const [row] = await pg()`SELECT x_handle, avatar FROM trader_names WHERE wallet = ${id}`;
      if (row) name = { handle: row.x_handle, avatar: row.avatar };
    } else {
      const rows = await pg()`SELECT wallet, x_handle, avatar FROM trader_names WHERE lower(x_handle) = ${id.toLowerCase()} ORDER BY created_at`;
      if (!rows.length) return null;
      wallets = rows.map((r: any) => r.wallet);
      name = { handle: rows[0].x_handle, avatar: rows[0].avatar };
    }
    const [results, scores, trades] = await Promise.all([
      walletResults(wallets),
      traderScores(),
      chQuery<{ signature: string; wallet: string; ts: number; take_id: number; kind: string; action: string | null; usdc: number; shares: number }>(
        `SELECT signature, wallet, toUnixTimestamp(ts) AS ts, take_id, kind, action, usdc / 1e6 AS usdc, shares / 1e6 AS shares
         FROM market_events FINAL
         WHERE wallet IN {wallets:Array(String)} AND kind IN ('order', 'buy', 'sell', 'claim', 'refund', 'redeem')
           AND take_id NOT IN {hidden:Array(UInt64)}
         ORDER BY slot DESC, id DESC LIMIT 200`,
        { wallets, hidden: (await pg()`SELECT take_id FROM hidden_markets`).map((r: any) => Number(r.take_id)) },
      ),
    ]);
    // Rank among every trader with a finished market, by P&L; several wallets rank as their best.
    const ranks = wallets.map((w) => scores.findIndex((s) => s.wallet === w)).filter((i) => i >= 0);
    return {
      name,
      wallets,
      rank: ranks.length ? Math.min(...ranks) + 1 : null,
      ranked: scores.length,
      totals: {
        pnl: results.reduce((n, r) => n + r.net, 0),
        spent: results.reduce((n, r) => n + r.spent, 0),
        markets: results.length,
        won: results.filter((r) => r.net > 0).length,
      },
      results,
      trades: trades.map(
        (t): TraderTrade => ({
          sig: t.signature,
          wallet: t.wallet,
          ts: Number(t.ts),
          takeId: Number(t.take_id),
          kind: t.kind,
          action: t.action === "back" || t.action === "fade" ? t.action : null,
          usdc: Number(t.usdc),
          shares: Number(t.shares),
        }),
      ),
    };
  });
  if (!profile) return bad("no trader shows that handle", 404);
  return Response.json(profile, { headers: { "cache-control": "no-store" } });
}
