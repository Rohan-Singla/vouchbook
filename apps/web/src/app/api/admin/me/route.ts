import { NextResponse, type NextRequest } from "next/server";
import { reviewer } from "@/lib/admin";

/** Whether this request may use /admin: { admin, as }. Shows or hides the Admin link. */
export async function GET(req: NextRequest) {
  const who = await reviewer(req);
  return NextResponse.json({ admin: !!who, as: who }, { headers: { "cache-control": "no-store" } });
}
