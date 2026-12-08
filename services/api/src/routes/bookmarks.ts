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

/** ?owner=<wallet>: the traders that wallet saved, newest first, { saved: string[] }. */
export async function GET(req: Request) {
  const owner = address(query(req).get("owner"));
  if (!owner) return bad("bad wallet address");
  const rows = await pg()`SELECT wallet FROM bookmarks WHERE owner = ${owner} ORDER BY created_at DESC`;
  return Response.json({ saved: rows.map((r: any) => r.wallet) }, { headers: { "cache-control": "no-store" } });
}

/** { owner, wallet, on }: save or unsave a trader. Saving sends no notifications; following does. */
export async function POST(req: Request) {
  if (!(await allow(`bookmarks:${clientIp(req)}`, 60, 3600))) return bad("too many changes; try again later", 429);
  const b = (await req.json().catch(() => ({}))) as { owner?: string; wallet?: string; on?: boolean };
  const owner = address(b.owner);
  const wallet = address(b.wallet);
  if (!owner || !wallet || owner === wallet) return bad("bad wallet address");
  if (b.on) await pg()`INSERT INTO bookmarks (owner, wallet) VALUES (${owner}, ${wallet}) ON CONFLICT DO NOTHING`;
  else await pg()`DELETE FROM bookmarks WHERE owner = ${owner} AND wallet = ${wallet}`;
  return Response.json({ ok: true });
}
