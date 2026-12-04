import { NextResponse } from "next/server";
import { listSubmissions } from "@/lib/submissions";

/** Take ids whose creator confirmed the call by logging in with X as the post's author. */
export async function GET() {
  const all = await listSubmissions();
  const takeIds = all.filter((s) => s.status === "listed" && s.byCreator && s.takeId !== undefined).map((s) => s.takeId!);
  return NextResponse.json({ takeIds }, { headers: { "cache-control": "public, max-age=30" } });
}
