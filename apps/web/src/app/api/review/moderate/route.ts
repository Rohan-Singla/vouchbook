import { NextResponse, type NextRequest } from "next/server";
import { reviewer } from "@/lib/admin";
import { moderate, readModeration } from "@/lib/moderation";
import { fetchTake } from "@/lib/takes";

/** Admin: every moderation record. */
export async function GET(req: NextRequest) {
  if (!(await reviewer(req))) return NextResponse.json({ error: "not a reviewer" }, { status: 401 });
  return NextResponse.json(await readModeration());
}

/** Admin: { takeId, action: "hide" | "unhide" | "feature" | "unfeature" | "cancel", reason }. */
export async function POST(req: NextRequest) {
  const who = await reviewer(req);
  if (!who) return NextResponse.json({ error: "not a reviewer" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { takeId?: number; action?: string; reason?: string };
  const takeId = Number(b.takeId);
  const reason = (b.reason ?? "").trim().slice(0, 300);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(takeId) || takeId < 0) return bad("bad market id");

  if (b.action === "unhide") {
    return NextResponse.json(await moderate((m) => void (m.hidden = m.hidden.filter((h) => h.takeId !== takeId))));
  }
  if (b.action === "feature" || b.action === "unfeature") {
    return NextResponse.json(
      await moderate((m) => {
        m.featured = m.featured.filter((id) => id !== takeId);
        if (b.action === "feature") m.featured.unshift(takeId);
      }),
    );
  }
  if (!reason) return bad("give a reason; it is shown on the market");
  const take = await fetchTake(takeId).catch(() => null);
  if (!take) return bad("no such market", 404);

  if (b.action === "hide") {
    return NextResponse.json(
      await moderate((m) => {
        m.hidden = [...m.hidden.filter((h) => h.takeId !== takeId), { takeId, reason, by: who, at: now }];
      }),
    );
  }
  if (b.action === "cancel") {
    // The registry refuses Cancelled once the pre-market has ended; leave the keeper a minute.
    if (take.status !== "open" || take.vault.launched || now > take.commitEndTs - 60)
      return bad("only a market still in its pre-market can be cancelled; hide it instead");
    return NextResponse.json(
      await moderate((m) => {
        if (m.cancels.some((c) => c.takeId === takeId && c.status !== "failed")) return;
        m.cancels.push({ takeId, reason, requestedBy: who, requestedAt: now, status: "pending" });
      }),
    );
  }
  return bad("action must be hide, unhide, feature, unfeature or cancel");
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
