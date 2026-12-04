import { NextResponse, type NextRequest } from "next/server";
import { authorised, listSubmissions, updateSubmission } from "@/lib/submissions";

/** Reviewer: every submission, newest first. */
export async function GET(req: NextRequest) {
  if (!authorised(req.headers.get("authorization"))) return NextResponse.json({ error: "not a reviewer" }, { status: 401 });
  const all = await listSubmissions();
  return NextResponse.json({ submissions: all.sort((a, b) => b.createdAt - a.createdAt) });
}

/** Reviewer: { id, action: "approve" | "reject", reason? }. Approved ones are opened by the keeper. */
export async function POST(req: NextRequest) {
  if (!authorised(req.headers.get("authorization"))) return NextResponse.json({ error: "not a reviewer" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { id?: string; action?: string; reason?: string };
  const now = Math.floor(Date.now() / 1000);
  try {
    if (b.action === "approve") {
      // A failed listing can be approved again (for example after the keeper was down).
      return NextResponse.json({ submission: await updateSubmission(b.id ?? "", ["pending", "failed"], { status: "approved", reviewedAt: now, error: undefined }) });
    }
    if (b.action === "reject") {
      const reason = (b.reason ?? "").trim().slice(0, 300);
      if (!reason) return NextResponse.json({ error: "give a reason; the submitter sees it" }, { status: 400 });
      return NextResponse.json({ submission: await updateSubmission(b.id ?? "", ["pending", "failed"], { status: "rejected", reviewedAt: now, reason }) });
    }
    return NextResponse.json({ error: "action must be approve or reject" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
}
