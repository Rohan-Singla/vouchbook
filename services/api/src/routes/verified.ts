import { pg } from "@backtake/db";

/** Take ids whose creator confirmed the call by logging in with X as the post's author. */
export async function GET() {
  const rows = await pg()`SELECT take_id FROM submissions WHERE status = 'listed' AND by_creator AND take_id IS NOT NULL`;
  return Response.json({ takeIds: rows.map((r: { take_id: string }) => Number(r.take_id)) }, { headers: { "cache-control": "public, max-age=30" } });
}
