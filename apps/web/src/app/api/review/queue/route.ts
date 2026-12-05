import { NextResponse, type NextRequest } from "next/server";
import { markKeeperSeen } from "@/lib/admin";
import { readModeration } from "@/lib/moderation";
import { authorised, listSubmissions } from "@/lib/submissions";

/** Keeper: approved submissions waiting to be opened on-chain. */
export async function GET(req: NextRequest) {
  if (!authorised(req.headers.get("authorization"))) return NextResponse.json({ error: "not authorised" }, { status: 401 });
  markKeeperSeen();
  const all = await listSubmissions();
  const m = await readModeration();
  return NextResponse.json({
    submissions: all.filter((s) => s.status === "approved"),
    // Markets an admin asked to cancel; the keeper closes them on chain and reports back.
    cancels: m.cancels.filter((c) => c.status === "pending").map((c) => c.takeId),
  });
}
