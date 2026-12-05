import { reviewer } from "../lib/admin";

/** Whether this request may use /admin: { admin, as }. Shows or hides the Admin link. */
export async function GET(req: Request) {
  const who = await reviewer(req);
  return Response.json({ admin: !!who, as: who }, { headers: { "cache-control": "no-store" } });
}
