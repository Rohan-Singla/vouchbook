import { creatorScores, traderScores } from "../lib/scores";
import { query } from "../lib/http";

/** Creators by calls they got right, traders by P&L on finished markets. ?handle= for one creator. */
export async function GET(req: Request) {
  const handle = query(req).get("handle")?.replace(/^@/, "").toLowerCase();
  const [creators, traders] = await Promise.all([creatorScores(), handle ? Promise.resolve([]) : traderScores()]);
  if (handle) {
    const creator = creators.find((c) => c.handle.toLowerCase() === handle) ?? null;
    return Response.json({ creator }, { headers: { "cache-control": "no-store" } });
  }
  return Response.json({ creators, traders }, { headers: { "cache-control": "no-store" } });
}
