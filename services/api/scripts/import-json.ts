// One-off: copies the old JSON stores (apps/web/data/*.json) into Postgres. Safe to rerun.
import { existsSync, readFileSync } from "node:fs";
import { pg } from "@backtake/db";

const dir = process.argv[2] ?? "../../apps/web/data";
const read = (f: string) => (existsSync(`${dir}/${f}`) ? JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) : null);
const at = (s?: number) => (s ? new Date(s * 1000) : null);

for (const s of read("submissions.json") ?? []) {
  await pg()`INSERT INTO x_posts (id, url, handle, text, data) VALUES (${s.snapshot.id}, ${s.post}, ${s.snapshot.author.handle}, ${s.snapshot.text}, ${s.snapshot}) ON CONFLICT DO NOTHING`;
  await pg()`
    INSERT INTO submissions (id, created_at, status, submitter, submitted_by, by_creator, handle, post, post_id, quote, asset, network, pool,
      pool_name, liquidity_usd, kind, above, upper, side, deadline_ts, challenge_secs, window_secs, snapshot, reviewed_at, reviewed_by,
      edits, reason, take_id, error)
    VALUES (${s.id}, ${at(s.createdAt)}, ${s.status}, ${s.submitter ?? null}, ${s.submittedBy ?? null}, ${!!s.byCreator}, ${s.handle}, ${s.post},
      ${s.snapshot.id}, ${s.quote}, ${s.asset}, ${s.network}, ${s.pool}, ${s.poolName}, ${s.liquidityUsd}, ${s.kind ?? "above"}, ${s.above},
      ${s.upper ?? null}, ${s.side}, ${s.deadlineTs}, ${s.challengeSecs}, ${s.windowSecs}, ${s.snapshot}, ${at(s.reviewedAt)},
      ${s.reviewedBy ?? null}, ${pg().array(s.edits ?? [], "text")}, ${s.reason ?? null}, ${s.takeId ?? null}, ${s.error ?? null})
    ON CONFLICT (id) DO NOTHING`;
}

const m = read("moderation.json");
for (const h of m?.hidden ?? [])
  await pg()`INSERT INTO hidden_markets (take_id, reason, hidden_by, hidden_at) VALUES (${h.takeId}, ${h.reason}, ${h.by}, ${at(h.at)}) ON CONFLICT DO NOTHING`;
for (const c of m?.cancels ?? [])
  await pg()`INSERT INTO market_cancels (take_id, reason, requested_by, requested_at, status, error)
    VALUES (${c.takeId}, ${c.reason}, ${c.requestedBy}, ${at(c.requestedAt)}, ${c.status}, ${c.error ?? null}) ON CONFLICT DO NOTHING`;
for (const id of m?.featured ?? []) await pg()`INSERT INTO featured_markets (take_id) VALUES (${id}) ON CONFLICT DO NOTHING`;

for (const c of read("comments.json") ?? []) {
  await pg()`INSERT INTO comments (id, take_id, parent_id, reply_to, handle, avatar, text, created_at, removed_by)
    VALUES (${c.id}, ${c.takeId}, ${c.parentId ?? null}, ${c.replyTo ?? null}, ${c.handle}, ${c.avatar}, ${c.text}, ${at(c.at)}, ${c.removedBy ?? null})
    ON CONFLICT DO NOTHING`;
  for (const h of c.likes ?? []) await pg()`INSERT INTO comment_likes (comment_id, handle) VALUES (${c.id}, ${h}) ON CONFLICT DO NOTHING`;
}
for (const f of read("feedback.json") ?? [])
  await pg()`INSERT INTO feedback (id, created_at, kind, message, contact, x_handle, page, done)
    VALUES (${f.id}, ${at(f.at)}, ${f.kind}, ${f.message}, ${f.contact}, ${f.xHandle}, ${f.page}, ${!!f.done}) ON CONFLICT DO NOTHING`;

const [counts] = await pg()`SELECT (SELECT count(*) FROM submissions) s, (SELECT count(*) FROM hidden_markets) h,
  (SELECT count(*) FROM market_cancels) c, (SELECT count(*) FROM comments) cm, (SELECT count(*) FROM feedback) f`;
console.log(counts);
process.exit(0);
