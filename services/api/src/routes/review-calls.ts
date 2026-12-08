import { pg } from "@backtake/db";
import { reviewer } from "../lib/admin";
import { CALL_KINDS, type CallKind } from "../lib/calls";
import { bad } from "../lib/http";

/** Admin: logged calls waiting for a decision, oldest first, and the last few decided. */
export async function GET(req: Request) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  const rows = await pg()`SELECT id, handle, url, text, posted_at, asset, kind, target, deadline_ts, price_then, logged_by, status, tone, result
    FROM calls WHERE status = 'pending' OR created_at > now() - interval '3 days' ORDER BY status = 'pending' DESC, created_at LIMIT 200`;
  return Response.json({
    calls: (rows as any[]).map((r) => ({
      id: Number(r.id),
      handle: r.handle,
      url: r.url,
      text: r.text,
      postedAt: Number(r.posted_at),
      asset: r.asset,
      kind: r.kind,
      target: Number(r.target),
      deadlineTs: Number(r.deadline_ts),
      priceThen: r.price_then === null ? null : Number(r.price_then),
      loggedBy: r.logged_by,
      status: r.status,
      tone: r.tone,
      result: r.result,
    })),
  });
}

/**
 * Admin: { id, action: "approve" | "reject", tone?, kind?, target?, deadlineTs? }. An approval can
 * correct what the logger read off the post; a changed call is scored afresh.
 */
export async function POST(req: Request) {
  const who = await reviewer(req);
  if (!who) return bad("not a reviewer", 401);
  const b = (await req.json().catch(() => ({}))) as { id?: number; action?: string; tone?: string; kind?: string; target?: number; deadlineTs?: number };
  const id = Number(b.id);
  if (!Number.isInteger(id)) return bad("bad id");
  if (b.action === "reject") {
    await pg()`UPDATE calls SET status = 'rejected', reviewed_by = ${who} WHERE id = ${id}`;
    return Response.json({ ok: true });
  }
  if (b.action !== "approve") return bad("unknown action");
  const tone = b.tone === "joke" ? "joke" : "serious";
  const [c] = await pg()`SELECT kind, target, deadline_ts, posted_at FROM calls WHERE id = ${id}`;
  if (!c) return bad("no such call", 404);
  const kind = (b.kind ?? c.kind) as CallKind;
  const target = Number(b.target ?? c.target);
  const deadline = Math.floor(Number(b.deadlineTs ?? c.deadline_ts));
  if (!CALL_KINDS.includes(kind) || !(target > 0) || !(deadline > Number(c.posted_at))) return bad("check the call's type, price and deadline");
  await pg()`UPDATE calls SET status = 'approved', reviewed_by = ${who}, tone = ${tone}, kind = ${kind}, target = ${target}, deadline_ts = ${deadline},
    result = NULL, price_end = NULL, scored_at = NULL, score_error = NULL WHERE id = ${id}`;
  return Response.json({ ok: true });
}
