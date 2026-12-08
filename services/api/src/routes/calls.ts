import { allow, cached, pg } from "@backtake/db";
import { CALL_KINDS, CALL_MAX_HORIZON_SECS, callProblem, type CallKind, type CallSummary, type LoggedCall } from "@backtake/shared";
import { author } from "../lib/author";
import { draftOf, toCall, unescapeHtml } from "../lib/calls";
import { coinOf, priceAt } from "../lib/coingecko";
import { bad, clientIp, query } from "../lib/http";
import { fetchPost, postId } from "../lib/x";

/** A creator needs this many scored serious calls before a hit rate is shown or ranked. */
export const MIN_SCORED = 3;

/** How far the call asked the price to move, as a fraction (0.25 = 25%). */
const reach = (c: LoggedCall) => (c.priceThen ? Math.abs(c.target / c.priceThen - 1) : 0);

export function summarise(calls: LoggedCall[]): CallSummary {
  const scored = calls.filter((c) => c.tone === "serious" && c.result);
  const hits = scored.filter((c) => c.result === "hit");
  const byReach = (a: LoggedCall, b: LoggedCall) => reach(b) - reach(a);
  return {
    logged: calls.length,
    open: calls.filter((c) => !c.result).length,
    scored: scored.length,
    hits: hits.length,
    hitRate: scored.length >= MIN_SCORED ? hits.length / scored.length : null,
    best: [...hits].sort(byReach)[0]?.id ?? null,
    worst: scored.filter((c) => c.result === "miss").sort(byReach)[0]?.id ?? null,
  };
}

const approved = () =>
  cached("api:calls:approved", 30, async () =>
    ((await pg()`SELECT * FROM calls WHERE status = 'approved' ORDER BY posted_at DESC`) as any[]).map(toCall),
  );

/**
 * Public. ?handle= → that creator's approved calls and scorecard. ?board=1 → creators ranked by
 * hit rate (at least MIN_SCORED scored calls). ?draft=<post link> → the post and what it seems to
 * call, to start the log form.
 */
export async function GET(req: Request) {
  const q = query(req);
  const draft = q.get("draft");
  if (draft !== null) {
    const id = postId(draft);
    if (!id) return bad("paste a link to a post on x.com");
    if (!(await allow(`calls-draft:${clientIp(req)}`, 30, 600))) return bad("slow down a little", 429);
    const post = await fetchPost(id);
    if (!post) return bad("X did not return that post; it may be deleted or from a private account", 404);
    const [have] = await pg()`SELECT status FROM calls WHERE post_id = ${id}`;
    // A rejected reading can be logged again, read better.
    const already = have && have.status !== "rejected" ? have.status : null;
    return Response.json({ post: { ...post, text: unescapeHtml(post.text) }, draft: await draftOf(post), already });
  }
  const all = await approved();
  if (q.get("board")) {
    const by = new Map<string, LoggedCall[]>();
    for (const c of all) by.set(c.handle.toLowerCase(), [...(by.get(c.handle.toLowerCase()) ?? []), c]);
    const rows = [...by.values()]
      .map((calls) => ({ handle: calls[0].handle, ...summarise(calls) }))
      .sort((a, b) => (b.hitRate ?? -1) - (a.hitRate ?? -1) || b.scored - a.scored || b.logged - a.logged);
    return Response.json({ creators: rows, minScored: MIN_SCORED });
  }
  const handle = (q.get("handle") ?? "").replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{1,15}$/.test(handle)) return bad("bad handle");
  const calls = all.filter((c) => c.handle.toLowerCase() === handle);
  const [p] = await pg()`SELECT count(*)::int AS n FROM calls WHERE lower(handle) = ${handle} AND status = 'pending'`;
  return Response.json({ calls, summary: summarise(calls), pending: p.n, minScored: MIN_SCORED });
}

/**
 * Log a call: { url, asset, kind, target, deadlineTs }. Needs an X login or a signed wallet, like
 * comments. It waits for an admin before it counts. A post whose earlier reading was rejected can be
 * logged again; that reading is replaced and goes back for review.
 */
export async function POST(req: Request) {
  const who = await author(req);
  if (!who) return bad("log in with X or connect a wallet to log a call", 401);
  if (!(await allow(`calls-log:${who.handle.toLowerCase()}`, 20, 3600)) || !(await allow(`calls-log-ip:${clientIp(req)}`, 40, 3600)))
    return bad("slow down a little; try again later", 429);
  const b = (await req.json().catch(() => ({}))) as { url?: string; asset?: string; kind?: string; target?: number; deadlineTs?: number };
  const id = postId(b.url ?? "");
  if (!id) return bad("paste a link to a post on x.com");
  const post = await fetchPost(id);
  if (!post) return bad("X did not return that post", 404);
  const kind = b.kind as CallKind;
  if (!CALL_KINDS.includes(kind)) return bad("pick what the call says the price does");
  const target = Number(b.target);
  if (!(target > 0) || !Number.isFinite(target)) return bad("the price must be a positive number");
  const postedAt = Math.floor(Date.parse(post.createdAt) / 1000);
  const deadline = Math.floor(Number(b.deadlineTs));
  if (!(deadline > postedAt)) return bad("the deadline must be after the post");
  if (deadline - postedAt > CALL_MAX_HORIZON_SECS) return bad("pick a deadline within two years of the post");
  const asset = (b.asset ?? "").trim().replace(/^\$/, "").toUpperCase();
  if (!/^[A-Z0-9]{2,10}$/.test(asset)) return bad("name the coin by its ticker, like SOL");
  const coin = await coinOf(asset).catch(() => null);
  if (!coin) return bad(`CoinGecko does not know ${asset}, so the call could not be scored`);
  // Without the price at posting the reading cannot be checked, and a touch call already true then
  // would score at once: refuse rather than guess.
  const priceThen = await priceAt(coin.id, postedAt).catch(() => null);
  if (priceThen === null) return bad(`CoinGecko did not return ${asset}'s price when this was posted; try again in a minute`, 503);
  const problem = callProblem(kind, target, priceThen);
  if (problem) return bad(problem);
  const url = `https://x.com/${post.author.handle}/status/${post.id}`;
  const [row] = await pg()`
    INSERT INTO calls (post_id, handle, url, text, posted_at, asset, coin_id, kind, target, deadline_ts, price_then, logged_by)
    VALUES (${post.id}, ${post.author.handle}, ${url}, ${unescapeHtml(post.text)}, ${postedAt}, ${asset}, ${coin.id}, ${kind}, ${target}, ${deadline}, ${priceThen}, ${who.handle})
    ON CONFLICT (post_id) DO UPDATE SET asset = EXCLUDED.asset, coin_id = EXCLUDED.coin_id, kind = EXCLUDED.kind, target = EXCLUDED.target,
      deadline_ts = EXCLUDED.deadline_ts, price_then = EXCLUDED.price_then, logged_by = EXCLUDED.logged_by, text = EXCLUDED.text,
      status = 'pending', tone = 'serious', reviewed_by = NULL, reviewed_at = NULL, result = NULL, price_end = NULL, scored_at = NULL,
      score_error = NULL, created_at = now()
    WHERE calls.status = 'rejected'
    RETURNING id`;
  if (!row) return bad("that post is already logged", 409);
  return Response.json({ id: Number(row.id), status: "pending" });
}
