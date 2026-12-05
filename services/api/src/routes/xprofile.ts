import { query } from "../lib/http";
import { fetchProfile } from "../lib/x";

/** ?handle=<x handle>: public profile, follower counts and recent engagement, or 404. */
export async function GET(req: Request) {
  const handle = (query(req).get("handle") ?? "").replace(/^@/, "");
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return Response.json({ error: "not an X handle" }, { status: 400 });
  const profile = await fetchProfile(handle);
  if (!profile) return Response.json({ error: "profile unavailable" }, { status: 404 });
  return Response.json(profile, { headers: { "cache-control": "public, max-age=1800" } });
}
