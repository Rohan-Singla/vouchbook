import { NextResponse, type NextRequest } from "next/server";
import { moderate } from "@/lib/moderation";
import { authorised, updateSubmission } from "@/lib/submissions";

/** Keeper: { id, takeId } once a market is open, or { id, error } if opening it failed. */
export async function POST(req: NextRequest) {
  if (!authorised(req.headers.get("authorization"))) return NextResponse.json({ error: "not authorised" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { id?: string; takeId?: number; error?: string; cancelled?: number };
  if (Number.isInteger(b.cancelled)) {
    // { cancelled: takeId, error? }: the keeper's answer to a cancel request.
    await moderate((m) => {
      const c = m.cancels.find((x) => x.takeId === b.cancelled && x.status === "pending");
      if (c) Object.assign(c, b.error ? { status: "failed", error: String(b.error).slice(0, 300) } : { status: "done" });
    });
    return NextResponse.json({ ok: true });
  }
  try {
    const patch = Number.isInteger(b.takeId) ? { status: "listed" as const, takeId: b.takeId } : { status: "failed" as const, error: String(b.error ?? "unknown error").slice(0, 300) };
    return NextResponse.json({ submission: await updateSubmission(b.id ?? "", ["approved"], patch) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 409 });
  }
}
