import { randomBytes, timingSafeEqual } from "node:crypto";
import type { MarketKind } from "@backtake/shared";
import { pg } from "@backtake/db";
import { savePost, type XPost } from "./x";

export type SubmissionStatus = "pending" | "approved" | "listed" | "rejected" | "failed";

export interface Submission {
  id: string;
  createdAt: number;
  status: SubmissionStatus;
  /** Wallet that submitted. Not signed: it only decides whose "My submissions" list shows it. */
  submitter: string | null;
  /** X handle the submitter was logged in as (verified through Privy), if any. */
  submittedBy?: string | null;
  /** The logged-in X account is the post's author: the creator listed their own call. */
  byCreator?: boolean;
  handle: string;
  post: string;
  quote: string;
  asset: string;
  network: string;
  pool: string;
  poolName: string;
  liquidityUsd: number;
  /** Market type; "above" when absent (submissions from before types existed). */
  kind?: MarketKind;
  above: string;
  /** Upper line of a range market, or the stop of a long or short. */
  upper?: string;
  side: "yes" | "no";
  deadlineTs: number;
  challengeSecs: number;
  windowSecs: number;
  /** mUSDC the pre-market must collect before the market can go live, else everyone is refunded. */
  minTotal: number;
  snapshot: XPost;
  reviewedAt?: number;
  /** "@handle" of the admin who decided, or "token". */
  reviewedBy?: string;
  /** What the reviewer changed before approving, e.g. "price line 67 to 67.5". */
  edits?: string[];
  reason?: string;
  takeId?: number;
  error?: string;
}

// Rows are mapped to the Submission shape the web app and the keeper already read.
const fromRow = (r: Record<string, any>): Submission => ({
  id: r.id,
  createdAt: Math.floor(new Date(r.created_at).getTime() / 1000),
  status: r.status,
  submitter: r.submitter,
  submittedBy: r.submitted_by,
  byCreator: r.by_creator,
  handle: r.handle,
  post: r.post,
  quote: r.quote,
  asset: r.asset,
  network: r.network,
  pool: r.pool,
  poolName: r.pool_name,
  liquidityUsd: r.liquidity_usd,
  kind: r.kind,
  above: r.above,
  ...(r.upper ? { upper: r.upper } : {}),
  side: r.side,
  deadlineTs: Number(r.deadline_ts),
  challengeSecs: r.challenge_secs,
  windowSecs: r.window_secs,
  minTotal: r.min_total,
  snapshot: r.snapshot,
  ...(r.reviewed_at ? { reviewedAt: Math.floor(new Date(r.reviewed_at).getTime() / 1000) } : {}),
  ...(r.reviewed_by ? { reviewedBy: r.reviewed_by } : {}),
  ...(r.edits?.length ? { edits: r.edits } : {}),
  ...(r.reason ? { reason: r.reason } : {}),
  ...(r.take_id !== null ? { takeId: Number(r.take_id) } : {}),
  ...(r.error ? { error: r.error } : {}),
});

export async function listSubmissions(filter: { status?: SubmissionStatus; submitter?: string } = {}) {
  const rows = await pg()`
    SELECT * FROM submissions
    WHERE (${filter.status ?? null}::text IS NULL OR status = ${filter.status ?? null})
      AND (${filter.submitter ?? null}::text IS NULL OR submitter = ${filter.submitter ?? null})
    ORDER BY created_at DESC`;
  return rows.map(fromRow);
}

export async function getSubmission(id: string) {
  const [row] = await pg()`SELECT * FROM submissions WHERE id = ${id}`;
  return row ? fromRow(row) : null;
}

export async function addSubmission(s: Omit<Submission, "id" | "createdAt" | "status">) {
  await savePost(s.snapshot);
  return pg().begin(async (tx) => {
    // One live submission per post; the lock stops two requests for the same post both inserting.
    await tx`SELECT pg_advisory_xact_lock(hashtext(${s.post}))`;
    const [existing] = await tx`SELECT * FROM submissions WHERE post = ${s.post} AND status IN ('pending', 'approved', 'listed') LIMIT 1`;
    if (existing) {
      // The creator, logged in with X, confirms a call someone else already listed. The listing
      // keeps its lister (they earn the lister share) and its terms; a creator who says the other
      // side is refused rather than shown as confirming terms they contradict.
      if (s.byCreator && !existing.by_creator) {
        if (existing.side !== s.side)
          throw new Error("this post is already listed with you on the other side; send feedback if the listing gets your call wrong");
        // Confirming means the creator stands behind these exact terms, so they must match.
        // Prices compare as numbers ("70" and "70.00" agree); asset and pool settle which coin, and
        // for an outperform market which way round.
        const num = (v: string | null | undefined) => (v == null ? null : Number(v));
        const same =
          (existing.kind ?? "above") === (s.kind ?? "above") &&
          existing.asset === s.asset &&
          existing.pool === s.pool &&
          num(existing.above) === num(s.above) &&
          num(existing.upper) === num(s.upper ?? null);
        if (!same)
          throw new Error(
            `this post is already listed by @${existing.submitted_by ?? "someone"} with different terms; send feedback if they get your call wrong`,
          );
        // Only if the line is still the one compared above: a reviewer editing it at the same moment wins.
        const [row] = await tx`UPDATE submissions SET by_creator = true
          WHERE id = ${existing.id} AND status IN ('pending', 'approved', 'listed') AND above = ${existing.above} AND upper IS NOT DISTINCT FROM ${existing.upper} RETURNING *`;
        if (!row) throw new Error("the listing's terms just changed; check them and try again");
        return fromRow(row);
      }
      throw new Error("this post already has a market or a submission under review");
    }
    const [row] = await tx`
      INSERT INTO submissions (id, status, submitter, submitted_by, by_creator, handle, post, post_id, quote, asset, network,
        pool, pool_name, liquidity_usd, kind, above, upper, side, deadline_ts, challenge_secs, window_secs, min_total, snapshot)
      VALUES (${randomBytes(6).toString("hex")}, 'pending', ${s.submitter}, ${s.submittedBy ?? null}, ${!!s.byCreator}, ${s.handle},
        ${s.post}, ${s.snapshot.id}, ${s.quote}, ${s.asset}, ${s.network}, ${s.pool}, ${s.poolName}, ${s.liquidityUsd},
        ${s.kind ?? "above"}, ${s.above}, ${s.upper ?? null}, ${s.side}, ${s.deadlineTs}, ${s.challengeSecs}, ${s.windowSecs},
        ${s.minTotal}, ${s.snapshot})
      RETURNING *`;
    return fromRow(row);
  });
}

const COLUMNS: Partial<Record<keyof Submission, string>> = {
  status: "status", quote: "quote", above: "above", challengeSecs: "challenge_secs", reviewedAt: "reviewed_at",
  reviewedBy: "reviewed_by", edits: "edits", reason: "reason", takeId: "take_id", error: "error", byCreator: "by_creator",
};

/** Applies `patch` if the row is still in one of the `from` states; the check and write are one statement. */
export async function updateSubmission(id: string, from: SubmissionStatus[], patch: Partial<Submission>) {
  const set: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    const col = COLUMNS[k as keyof Submission];
    if (!col) throw new Error(`cannot update ${k}`);
    set[col] = k === "reviewedAt" && typeof v === "number" ? new Date(v * 1000) : k === "edits" ? pg().array(v as string[], "text") : (v ?? null);
  }
  const [row] = await pg()`UPDATE submissions SET ${pg()(set)} WHERE id = ${id} AND status IN ${pg()(from)} RETURNING *`;
  if (row) return fromRow(row);
  const current = await getSubmission(id);
  throw new Error(current ? `submission is ${current.status}` : "no such submission");
}

/** Reviewer and keeper requests carry REVIEW_TOKEN; compared in constant time. */
export function authorised(header: string | null): boolean {
  const want = process.env.REVIEW_TOKEN;
  if (!want || !header) return false;
  const a = Buffer.from(header.replace(/^Bearer /, ""));
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
