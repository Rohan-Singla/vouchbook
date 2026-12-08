import { pg } from "@backtake/db";
import { CALL_KINDS, callDeadline, callProblem, type CallKind } from "@backtake/shared";
import { reviewer } from "../lib/admin";
import { toCall } from "../lib/calls";
import { coinIdOf, priceAt } from "../lib/coingecko";
import { bad } from "../lib/http";

/** Admin: logged calls waiting for a decision, oldest first, then the ones decided in the last 3 days, newest first. */
export async function GET(req: Request) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  const rows = await pg()`SELECT * FROM calls WHERE status = 'pending' OR reviewed_at > now() - interval '3 days'
    ORDER BY status = 'pending' DESC, CASE WHEN status = 'pending' THEN created_at END, reviewed_at DESC LIMIT 200`;
  return Response.json({ calls: (rows as any[]).map((r) => ({ ...toCall(r), loggedBy: r.logged_by, status: r.status })) });
}

/**
 * Admin: { id, action: "approve" | "reject", tone?, asset?, kind?, target?, deadlineTs? }. An
 * approval can correct what the logger read off the post; a changed call is scored afresh.
 */
export async function POST(req: Request) {
  const who = await reviewer(req);
  if (!who) return bad("not a reviewer", 401);
  const b = (await req.json().catch(() => ({}))) as { id?: number; action?: string; tone?: string; asset?: string; kind?: string; target?: number; deadlineTs?: number };
  const id = Number(b.id);
  if (!Number.isInteger(id)) return bad("bad id");
  if (b.action === "reject") {
    // Only a call still waiting: a decision made from a stale admin page must not undo another.
    const done = await pg()`UPDATE calls SET status = 'rejected', reviewed_by = ${who}, reviewed_at = now() WHERE id = ${id} AND status = 'pending' RETURNING 1`;
    return done.length ? Response.json({ ok: true }) : bad("someone already decided this call; reload", 409);
  }
  if (b.action !== "approve") return bad("unknown action");
  const tone = b.tone === "joke" ? "joke" : "serious";
  const [c] = await pg()`SELECT asset, coin_id, kind, target, deadline_ts, posted_at, price_then FROM calls WHERE id = ${id}`;
  if (!c) return bad("no such call", 404);
  // A different coin needs its own CoinGecko id and price at posting.
  let asset = c.asset as string;
  let coinId = c.coin_id as string;
  let priceThen = c.price_then === null ? null : Number(c.price_then);
  const wanted = String(b.asset ?? c.asset).trim().replace(/^\$/, "").toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(wanted)) return bad("name the coin by its ticker, like SOL");
  if (wanted !== asset || priceThen === null) {
    const found = wanted === asset ? coinId : await coinIdOf(wanted).catch(() => null);
    if (!found) return bad(`CoinGecko does not know ${wanted}`);
    asset = wanted;
    coinId = found;
    priceThen = await priceAt(found, Number(c.posted_at)).catch(() => null);
  }
  const kind = (b.kind ?? c.kind) as CallKind;
  const target = Number(b.target ?? c.target);
  if (!CALL_KINDS.includes(kind) || !(target > 0) || !Number.isFinite(target)) return bad("check the call's type and price");
  const when = callDeadline(kind, Number(c.posted_at), Math.floor(Number(b.deadlineTs ?? c.deadline_ts)));
  if ("problem" in when) return bad(when.problem);
  const deadline = when.deadline;
  if (priceThen === null) return bad(`CoinGecko did not return ${asset}'s price when this was posted; try again in a minute`, 503);
  const problem = callProblem(kind, target, priceThen);
  if (problem) return bad(problem);
  const done = await pg()`UPDATE calls SET status = 'approved', reviewed_by = ${who}, reviewed_at = now(), tone = ${tone}, asset = ${asset}, coin_id = ${coinId},
    price_then = ${priceThen}, kind = ${kind}, target = ${target}, deadline_ts = ${deadline},
    result = NULL, price_end = NULL, scored_at = NULL, score_error = NULL, checked_to = NULL WHERE id = ${id} AND status = 'pending' RETURNING 1`;
  return done.length ? Response.json({ ok: true }) : bad("someone already decided this call; reload", 409);
}
