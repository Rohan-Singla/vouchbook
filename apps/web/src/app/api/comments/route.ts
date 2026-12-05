import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { reviewer } from "@/lib/admin";
import { commentStore } from "@/lib/comments";
import { rateLimiter } from "@/lib/json-store";
import { verifiedXHandle } from "@/lib/x-auth";

const allow = rateLimiter(10, 600);

/** Public: ?takeId= → the market's comments, oldest first. */
export async function GET(req: NextRequest) {
  const takeId = Number(req.nextUrl.searchParams.get("takeId"));
  if (!Number.isInteger(takeId)) return bad("bad market id");
  const all = await commentStore.read();
  const rows = all.filter((c) => c.takeId === takeId && !c.removedBy).map(({ removedBy: _, ...c }) => c);
  return NextResponse.json({ comments: rows }, { headers: { "cache-control": "no-store" } });
}

/** X login required: { takeId, text, avatar? }. The handle comes from the verified login, never the body. */
export async function POST(req: NextRequest) {
  const handle = await verifiedXHandle(req);
  if (!handle) return bad("log in with X to comment", 401);
  if (!allow(handle.toLowerCase())) return bad("slow down a little; try again in a few minutes", 429);
  const b = (await req.json().catch(() => ({}))) as { takeId?: number; text?: string; avatar?: string };
  const takeId = Number(b.takeId);
  const text = (b.text ?? "").replace(/\s+\n/g, "\n").trim().slice(0, 500);
  if (!Number.isInteger(takeId) || takeId < 0) return bad("bad market id");
  if (!text) return bad("write something first");
  // Only X's own image host, so a comment cannot load an arbitrary URL in other people's browsers.
  const avatar = b.avatar && /^https:\/\/pbs\.twimg\.com\//.test(b.avatar) ? b.avatar.slice(0, 300) : null;
  const row = { id: randomBytes(5).toString("hex"), takeId, at: Math.floor(Date.now() / 1000), handle, avatar, text };
  await commentStore.update((all) => void all.push(row));
  return NextResponse.json({ comment: row });
}

/** Admin: ?id= removes a comment. */
export async function DELETE(req: NextRequest) {
  const who = await reviewer(req);
  if (!who) return bad("not a reviewer", 401);
  const id = req.nextUrl.searchParams.get("id");
  await commentStore.update((all) => {
    const c = all.find((x) => x.id === id);
    if (c) c.removedBy = who;
  });
  return NextResponse.json({ ok: true });
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
