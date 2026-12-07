import { pg } from "@backtake/db";

/**
 * Who listed each live take: takeIds are those the creator confirmed by logging in with X as the
 * post's author; listedBy maps every take to the X handle that listed it.
 */
export async function GET() {
  const rows = await pg()`SELECT take_id, by_creator, submitted_by FROM submissions WHERE status = 'listed' AND take_id IS NOT NULL`;
  const r = rows as { take_id: string; by_creator: boolean; submitted_by: string | null }[];
  return Response.json(
    {
      takeIds: r.filter((x) => x.by_creator).map((x) => Number(x.take_id)),
      listedBy: Object.fromEntries(r.filter((x) => x.submitted_by).map((x) => [Number(x.take_id), x.submitted_by])),
    },
    { headers: { "cache-control": "public, max-age=30" } },
  );
}
