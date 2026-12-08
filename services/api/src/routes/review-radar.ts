import { pg } from "@backtake/db";
import { reviewer } from "../lib/admin";
import { bad } from "../lib/http";
import { scanNext } from "../lib/radar";

/** Admin: watched creators and the calls found that are not yet dismissed or used, newest first. */
export async function GET(req: Request) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  const [creators, calls] = await Promise.all([
    pg()`SELECT handle, extract(epoch FROM last_checked_at)::bigint AS checked FROM radar_creators ORDER BY lower(handle)`,
    pg()`SELECT post_id, handle, url, text, extract(epoch FROM posted_at)::bigint AS posted, likes, asset, coin_id, target, price_then,
           kind, horizon, deadline_ts FROM radar_calls WHERE status = 'new' ORDER BY posted_at DESC LIMIT 100`,
  ]);
  return Response.json({
    creators: creators.map((c: any) => ({ handle: c.handle, checked: c.checked === null ? null : Number(c.checked) })),
    calls: calls.map((c: any) => ({
      postId: c.post_id,
      handle: c.handle,
      url: c.url,
      text: c.text,
      posted: Number(c.posted),
      likes: c.likes,
      asset: c.asset,
      coinId: c.coin_id,
      target: c.target,
      priceThen: c.price_then,
      kind: c.kind,
      horizon: c.horizon,
      deadlineTs: c.deadline_ts === null ? null : Number(c.deadline_ts),
    })),
  });
}

/**
 * Admin: { action: "watch" | "unwatch", handle }, { action: "dismiss" | "used", postId }, or
 * { action: "scan" } to read the next creator now.
 */
export async function POST(req: Request) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  const b = (await req.json().catch(() => ({}))) as { action?: string; handle?: string; postId?: string };
  const handle = (b.handle ?? "").trim().replace(/^@/, "");
  if (b.action === "watch" || b.action === "unwatch") {
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return bad("that is not an X handle");
    if (b.action === "watch") await pg()`INSERT INTO radar_creators (handle) VALUES (${handle}) ON CONFLICT DO NOTHING`;
    else await pg()`DELETE FROM radar_creators WHERE lower(handle) = ${handle.toLowerCase()}`;
    return Response.json({ ok: true });
  }
  if (b.action === "dismiss" || b.action === "used") {
    await pg()`UPDATE radar_calls SET status = ${b.action === "used" ? "used" : "dismissed"} WHERE post_id = ${b.postId ?? ""}`;
    return Response.json({ ok: true });
  }
  if (b.action === "scan") return Response.json({ found: await scanNext() });
  return bad("unknown action");
}
