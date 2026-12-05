import { pg } from "@backtake/db";
import { reviewer } from "../lib/admin";
import { bad } from "../lib/http";
import { feature, hide, readModeration, requestCancel, unfeature, unhide } from "../lib/moderation";

/** Admin: every moderation record. */
export async function GET(req: Request) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  return Response.json(await readModeration());
}

/** Admin: { takeId, action: "hide" | "unhide" | "feature" | "unfeature" | "cancel", reason }. */
export async function POST(req: Request) {
  const who = await reviewer(req);
  if (!who) return bad("not a reviewer", 401);
  const b = (await req.json().catch(() => ({}))) as { takeId?: number; action?: string; reason?: string };
  const takeId = Number(b.takeId);
  const reason = (b.reason ?? "").trim().slice(0, 300);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(takeId) || takeId < 0) return bad("bad market id");

  if (b.action === "unhide") await unhide(takeId);
  else if (b.action === "feature") await feature(takeId);
  else if (b.action === "unfeature") await unfeature(takeId);
  else {
    if (!reason) return bad("give a reason; it is shown on the market");
    // The projector keeps this row in step with the chain.
    const [take] = await pg()`SELECT status, commit_end_ts, market_pda FROM markets WHERE take_id = ${takeId}`;
    if (!take) return bad("no such market", 404);
    if (b.action === "hide") await hide(takeId, reason, who);
    else if (b.action === "cancel") {
      // The registry refuses Cancelled once the pre-market has ended; leave the keeper a minute.
      if (take.status !== "open" || take.market_pda || now > Number(take.commit_end_ts) - 60)
        return bad("only a market still in its pre-market can be cancelled; hide it instead");
      await requestCancel(takeId, reason, who);
    } else return bad("action must be hide, unhide, feature, unfeature or cancel");
  }
  return Response.json(await readModeration());
}
