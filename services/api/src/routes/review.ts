import { bad } from "../lib/http";
import { MAX_QUOTE_BYTES, MIN_LIVE_SECS_AT_LAUNCH, parsePrice } from "@backtake/shared";
import { keeperSeenAt, reviewer } from "../lib/admin";
import { getSubmission, listSubmissions, updateSubmission, type Submission } from "../lib/submissions";

/** Admin: every submission, newest first, plus when the keeper last picked up the queue. */
export async function GET(req: Request) {
  const who = await reviewer(req);
  if (!who) return Response.json({ error: "not a reviewer" }, { status: 401 });
  const [submissions, seen] = await Promise.all([listSubmissions(), keeperSeenAt()]);
  return Response.json({ reviewer: who, keeperSeenAt: seen, submissions });
}

interface Body {
  id?: string;
  action?: string;
  reason?: string;
  /** Optional corrections applied on approve. */
  quote?: string;
  above?: string;
  challengeMins?: number;
}

/** Admin: { id, action: "approve" | "reject", reason?, quote?, above?, challengeMins? }. The keeper opens approved ones. */
export async function POST(req: Request) {
  const who = await reviewer(req);
  if (!who) return Response.json({ error: "not a reviewer" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Body;
  const now = Math.floor(Date.now() / 1000);
  try {
    if (b.action === "approve") {
      const row = await getSubmission(b.id ?? "");
      if (!row) return bad("no such submission", 404);
      const patch: Partial<Submission> = { status: "approved", reviewedAt: now, reviewedBy: who, error: undefined };
      const edits: string[] = [];

      if (b.quote !== undefined && b.quote.trim() !== row.quote) {
        const quote = b.quote.trim();
        if (!quote) return bad("the quote cannot be empty");
        if (Buffer.byteLength(quote) > MAX_QUOTE_BYTES) return bad(`the quote is ${Buffer.byteLength(quote)} bytes; the limit is ${MAX_QUOTE_BYTES} (emoji and symbols count as 2 to 4)`);
        patch.quote = quote;
        edits.push("quote reworded");
      }
      // Compared as numbers: retyping "70" as "70.00" is not an edit and keeps a creator's confirmation.
      if (b.above !== undefined && Number(b.above.trim()) !== Number(row.above)) {
        try {
          const p = parsePrice(b.above.trim());
          if (p.mantissa.toString().length > 8) return bad("use at most 8 significant digits for the price line");
        } catch {
          return bad("the price line must be a plain positive number, like 67.5");
        }
        // The same per-type rules the submission passed, so an approved edit cannot fail at the keeper.
        const kind = row.kind ?? "above";
        const line = b.above.trim();
        if (kind === "outperform") return bad("an outperform market has no price line to edit");
        if (kind === "fear-greed" && !(/^\d{1,2}$/.test(line) && Number(line) >= 1)) return bad("the index level must be a whole number from 1 to 99");
        if (kind === "range" && !(Number(row.upper) > Number(line))) return bad(`the lower line must stay below the upper line (${row.upper})`);
        if (kind === "long" && !(Number(row.upper) < Number(line))) return bad(`the take profit must stay above the stop (${row.upper})`);
        if (kind === "short" && !(Number(row.upper) > Number(line))) return bad(`the take profit must stay below the stop (${row.upper})`);
        patch.above = line;
        edits.push(`price line ${row.above} to ${patch.above}`);
        // The creator confirmed the old line, not this one. Set even if it read false: a confirmation
        // can land between the read above and this write.
        patch.byCreator = false;
      }
      let challengeSecs = row.challengeSecs;
      if (b.challengeMins !== undefined && Math.round(b.challengeMins * 60) !== row.challengeSecs) {
        challengeSecs = Math.round(Number(b.challengeMins) * 60);
        if (!(challengeSecs >= 600 && challengeSecs <= 7 * 86400)) return bad("the pre-market must last between 10 minutes and 7 days");
        patch.challengeSecs = challengeSecs;
        edits.push(`pre-market ${Math.round(row.challengeSecs / 60)} to ${Math.round(challengeSecs / 60)} min`);
      }
      // The keeper opens it within a minute; the pre-market then has to end with time to launch.
      const live = row.deadlineTs - row.windowSecs - (now + 60 + challengeSecs);
      if (live < MIN_LIVE_SECS_AT_LAUNCH + 300) return bad("the pre-market no longer fits before the deadline; shorten it or reject");
      if (edits.length) patch.edits = edits;

      // A failed listing can be approved again (for example after the keeper was down).
      return Response.json({ submission: await updateSubmission(row.id, ["pending", "failed"], patch) });
    }
    if (b.action === "reject") {
      const reason = (b.reason ?? "").trim().slice(0, 300);
      if (!reason) return bad("give a reason; the submitter sees it");
      return Response.json({ submission: await updateSubmission(b.id ?? "", ["pending", "failed"], { status: "rejected", reviewedAt: now, reviewedBy: who, reason }) });
    }
    return bad("action must be approve or reject");
  } catch (e) {
    return bad((e as Error).message, 409);
  }
}

