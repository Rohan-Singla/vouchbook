import { PublicKey } from "@solana/web3.js";
import { allow, pg } from "@backtake/db";
import { bad, clientIp, query } from "../lib/http";

const address = (s: unknown) => {
  try {
    return new PublicKey(String(s ?? "")).toBase58();
  } catch {
    return null;
  }
};

/** ?follower=<wallet>: the traders that wallet follows, { following: string[] }. */
export async function GET(req: Request) {
  const follower = address(query(req).get("follower"));
  if (!follower) return bad("bad wallet address");
  const rows = await pg()`SELECT wallet FROM follows WHERE follower = ${follower} ORDER BY created_at`;
  return Response.json({ following: rows.map((r: any) => r.wallet) }, { headers: { "cache-control": "no-store" } });
}

/** { follower, wallet, on }: follow or unfollow a trader; their bets then show in the follower's bell. */
export async function POST(req: Request) {
  if (!(await allow(`follows:${clientIp(req)}`, 60, 3600))) return bad("too many changes; try again later", 429);
  const b = (await req.json().catch(() => ({}))) as { follower?: string; wallet?: string; on?: boolean };
  const follower = address(b.follower);
  const wallet = address(b.wallet);
  if (!follower || !wallet || follower === wallet) return bad("bad wallet address");
  if (b.on) await pg()`INSERT INTO follows (follower, wallet) VALUES (${follower}, ${wallet}) ON CONFLICT DO NOTHING`;
  else await pg()`DELETE FROM follows WHERE follower = ${follower} AND wallet = ${wallet}`;
  return Response.json({ ok: true });
}
