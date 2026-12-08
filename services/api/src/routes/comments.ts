import { randomBytes } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { allow, pg } from "@backtake/db";
import { commentAuthMessage } from "@backtake/shared";
import { reviewer } from "../lib/admin";
import { bad, clientIp, query } from "../lib/http";
import { signedBy } from "../lib/signed";
import { verifiedXHandle } from "../lib/x-auth";

/** How long a signed comment message stays usable. */
const WALLET_AUTH_SECS = 3600;

/**
 * Who is commenting: the verified X handle when there is one, else a browser wallet that signed
 * commentAuthMessage within the hour (headers x-wallet, x-wallet-ts, x-wallet-sig). A wallet
 * comments under its address; the page shows its X handle if it has opted in to showing one.
 */
async function commenter(req: Request): Promise<{ handle: string; wallet: string | null } | null> {
  const handle = await verifiedXHandle(req);
  if (handle) return { handle, wallet: null };
  const h = req.headers;
  const ts = Number(h.get("x-wallet-ts"));
  if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > WALLET_AUTH_SECS) return null;
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(h.get("x-wallet") ?? "");
  } catch {
    return null;
  }
  const address = wallet.toBase58();
  return signedBy(wallet, commentAuthMessage(address, ts), h.get("x-wallet-sig") ?? "") ? { handle: address, wallet: address } : null;
}

/** Public: ?takeId= → the market's comments, oldest first. */
export async function GET(req: Request) {
  // Number(null) is 0: a missing id must not read as market #0.
  const takeId = Number(query(req).get("takeId") ?? NaN);
  if (!Number.isInteger(takeId)) return bad("bad market id");
  const rows = await pg()`
    SELECT c.id, c.take_id, c.parent_id, c.reply_to, c.handle, c.avatar, c.text, c.created_at, c.wallet,
           coalesce(array_agg(l.handle ORDER BY l.created_at) FILTER (WHERE l.handle IS NOT NULL), '{}') AS likes
    FROM comments c LEFT JOIN comment_likes l ON l.comment_id = c.id
    WHERE c.take_id = ${takeId} AND c.removed_by IS NULL
    GROUP BY c.id ORDER BY c.created_at`;
  return Response.json({ comments: rows.map(toComment) }, { headers: { "cache-control": "no-store" } });
}

/** X login or a signed wallet: { takeId, text, avatar?, parentId? }. The author comes from the proof, never the body. */
export async function POST(req: Request) {
  const who = await commenter(req);
  if (!who) return bad("log in with X or connect a wallet to comment", 401);
  const { handle, wallet } = who;
  if (!(await allow(`comment:${handle.toLowerCase()}`, 10, 600))) return bad("slow down a little; try again in a few minutes", 429);
  // A wallet costs nothing to make, so wallet authors also share a budget per network address.
  if (wallet && !(await allow(`comment-ip:${clientIp(req)}`, 20, 600))) return bad("slow down a little; try again in a few minutes", 429);
  const b = (await req.json().catch(() => ({}))) as { takeId?: number; text?: string; avatar?: string; parentId?: string };
  const takeId = Number(b.takeId);
  const text = (b.text ?? "").replace(/\s+\n/g, "\n").trim().slice(0, 500);
  if (!Number.isInteger(takeId) || takeId < 0) return bad("bad market id");
  if (!text) return bad("write something first");
  // Only X's own image host, so a comment cannot load an arbitrary URL in other people's browsers.
  const avatar = !wallet && b.avatar && /^https:\/\/pbs\.twimg\.com\//.test(b.avatar) ? b.avatar.slice(0, 300) : null;
  let thread: { parentId: string; replyTo: string } | null = null;
  if (b.parentId) {
    const [parent] = await pg()`SELECT id, parent_id, handle FROM comments WHERE id = ${b.parentId} AND take_id = ${takeId} AND removed_by IS NULL`;
    if (!parent) return bad("that comment is gone");
    // Replies are one level deep: a reply to a reply joins the same thread.
    thread = { parentId: parent.parent_id ?? parent.id, replyTo: parent.handle };
  }
  const [row] = await pg()`
    INSERT INTO comments (id, take_id, parent_id, reply_to, handle, avatar, text, wallet)
    VALUES (${randomBytes(5).toString("hex")}, ${takeId}, ${thread?.parentId ?? null}, ${thread?.replyTo ?? null}, ${handle}, ${avatar || null}, ${text}, ${wallet})
    RETURNING *, '{}'::text[] AS likes`;
  return Response.json({ comment: toComment(row) });
}

/** X login or a signed wallet: ?id= toggles your like on a comment. */
export async function PATCH(req: Request) {
  const who = await commenter(req);
  if (!who) return bad("log in with X or connect a wallet to like", 401);
  const { handle } = who;
  if (!(await allow(`like:${handle.toLowerCase()}`, 60, 600))) return bad("slow down a little", 429);
  if (who.wallet && !(await allow(`like-ip:${clientIp(req)}`, 120, 600))) return bad("slow down a little", 429);
  const id = query(req).get("id") ?? "";
  const likes = await pg().begin(async (tx) => {
    const [c] = await tx`SELECT id FROM comments WHERE id = ${id} AND removed_by IS NULL`;
    if (!c) return null;
    const removed = await tx`DELETE FROM comment_likes WHERE comment_id = ${id} AND handle = ${handle} RETURNING 1`;
    if (!removed.length) await tx`INSERT INTO comment_likes (comment_id, handle) VALUES (${id}, ${handle}) ON CONFLICT DO NOTHING`;
    const rows = await tx`SELECT handle FROM comment_likes WHERE comment_id = ${id} ORDER BY created_at`;
    return rows.map((r: { handle: string }) => r.handle);
  });
  if (!likes) return bad("that comment is gone", 404);
  return Response.json({ likes });
}

/** Admin: ?id= removes a comment. It is kept for the record and never served again. */
export async function DELETE(req: Request) {
  const who = await reviewer(req);
  if (!who) return bad("not a reviewer", 401);
  await pg()`UPDATE comments SET removed_by = ${who} WHERE id = ${query(req).get("id") ?? ""}`;
  return Response.json({ ok: true });
}

const toComment = (r: any) => ({
  id: r.id,
  takeId: Number(r.take_id),
  at: Math.floor(new Date(r.created_at).getTime() / 1000),
  handle: r.handle,
  ...(r.wallet ? { wallet: r.wallet } : {}),
  avatar: r.avatar,
  text: r.text,
  ...(r.parent_id ? { parentId: r.parent_id, replyTo: r.reply_to } : {}),
  likes: r.likes ?? [],
});
