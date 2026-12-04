import { NextResponse, type NextRequest } from "next/server";
import { fetchProfile } from "@/lib/x";

/** ?handle=<x handle>: public profile, follower counts and recent engagement, or 404. */
export async function GET(req: NextRequest) {
  const handle = (req.nextUrl.searchParams.get("handle") ?? "").replace(/^@/, "");
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return NextResponse.json({ error: "not an X handle" }, { status: 400 });
  const profile = await fetchProfile(handle);
  if (!profile) return NextResponse.json({ error: "profile unavailable" }, { status: 404 });
  return NextResponse.json(profile, { headers: { "cache-control": "public, max-age=1800" } });
}
