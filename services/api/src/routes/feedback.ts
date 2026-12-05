import { randomBytes } from "node:crypto";
import { allow } from "@backtake/db";
import { reviewer } from "../lib/admin";
import { addFeedback, listFeedback, markFeedback, type Feedback } from "../lib/feedback";
import { bad, clientIp } from "../lib/http";
import { verifiedXHandle } from "../lib/x-auth";

const KINDS = ["bug", "idea", "market", "other"] as const;

/** Anyone: { kind, message, contact?, page? }. */
export async function POST(req: Request) {
  if (!(await allow(`feedback:${clientIp(req)}`, 5, 3600))) return bad("thanks, that is plenty for one hour", 429);
  const b = (await req.json().catch(() => ({}))) as Partial<Feedback>;
  const message = (b.message ?? "").trim().slice(0, 2000);
  if (message.length < 5) return bad("write a little more");
  await addFeedback({
    id: randomBytes(5).toString("hex"),
    kind: KINDS.includes(b.kind as (typeof KINDS)[number]) ? (b.kind as Feedback["kind"]) : "other",
    message,
    contact: (b.contact ?? "").trim().slice(0, 120),
    xHandle: await verifiedXHandle(req),
    page: (b.page ?? "").slice(0, 200),
  });
  return Response.json({ ok: true });
}

/** Admin: everything sent, newest first. */
export async function GET(req: Request) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  return Response.json({ feedback: await listFeedback() });
}

/** Admin: { id, done } marks one handled. */
export async function PATCH(req: Request) {
  if (!(await reviewer(req))) return bad("not a reviewer", 401);
  const b = (await req.json().catch(() => ({}))) as { id?: string; done?: boolean };
  await markFeedback(b.id ?? "", !!b.done);
  return Response.json({ ok: true });
}
