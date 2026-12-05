import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { reviewer } from "@/lib/admin";
import { feedbackStore, type Feedback } from "@/lib/feedback";
import { rateLimiter } from "@/lib/json-store";
import { verifiedXHandle } from "@/lib/x-auth";

const allow = rateLimiter(5, 3600);
const KINDS = ["bug", "idea", "market", "other"] as const;

/** Anyone: { kind, message, contact?, page? }. */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  if (!allow(ip)) return bad("thanks, that is plenty for one hour", 429);
  const b = (await req.json().catch(() => ({}))) as Partial<Feedback>;
  const message = (b.message ?? "").trim().slice(0, 2000);
  if (message.length < 5) return bad("write a little more");
  const row: Feedback = {
    id: randomBytes(5).toString("hex"),
    at: Math.floor(Date.now() / 1000),
    kind: KINDS.includes(b.kind as (typeof KINDS)[number]) ? (b.kind as Feedback["kind"]) : "other",
    message,
    contact: (b.contact ?? "").trim().slice(0, 120),
    xHandle: await verifiedXHandle(req),
    page: (b.page ?? "").slice(0, 200),
  };
  await feedbackStore.update((all) => void all.push(row));
  return NextResponse.json({ ok: true });
}

/** Admin: everything sent, newest first. */
export async function GET(req: NextRequest) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  return NextResponse.json({ feedback: (await feedbackStore.read()).sort((a, b) => b.at - a.at) });
}

/** Admin: { id, done } marks one handled. */
export async function PATCH(req: NextRequest) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  const b = (await req.json().catch(() => ({}))) as { id?: string; done?: boolean };
  await feedbackStore.update((all) => {
    const f = all.find((x) => x.id === b.id);
    if (f) f.done = !!b.done;
  });
  return NextResponse.json({ ok: true });
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
