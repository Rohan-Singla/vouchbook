import { markKeeperSeen } from "../lib/admin";
import { readModeration } from "../lib/moderation";
import { authorised, listSubmissions } from "../lib/submissions";

/** Keeper: approved submissions waiting to be opened on-chain. */
export async function GET(req: Request) {
  if (!authorised(req.headers.get("authorization"))) return Response.json({ error: "not authorised" }, { status: 401 });
  await markKeeperSeen();
  const [submissions, m] = await Promise.all([listSubmissions({ status: "approved" }), readModeration()]);
  return Response.json({
    submissions: submissions.reverse(),
    // Markets an admin asked to cancel; the keeper closes them on chain and reports back.
    cancels: m.cancels.filter((c) => c.status === "pending").map((c) => c.takeId),
  });
}
