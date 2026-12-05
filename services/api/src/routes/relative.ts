import { query } from "../lib/http";
import { cgMain } from "../lib/coingecko";

/**
 * ?ids=a,b&from=ts&to=ts: each coin's USD price change from `from` to `to` (or now, if sooner),
 * read like the keeper settles it: the first CoinGecko point at or after each time.
 */
export async function GET(req: Request) {
  const ids = (query(req).get("ids") ?? "").split(",");
  const from = Number(query(req).get("from"));
  const to = Number(query(req).get("to") ?? Number.MAX_SAFE_INTEGER);
  if (ids.length !== 2 || !ids.every((i) => /^[a-z0-9-]{1,64}$/.test(i)) || !Number.isInteger(from) || !Number.isInteger(to)) {
    return Response.json({ error: "bad params" }, { status: 400 });
  }
  const now = Math.floor(Date.now() / 1000);
  const start = Math.min(from, now);
  const end = Math.min(to, now);
  try {
    const series = await Promise.all(
      ids.map(async (id) => {
        // The upper bound is rounded to the minute so viewers share one cached upstream call.
        const upTo = Math.floor(Math.min(end + 4200, now) / 60) * 60;
        const b = (await cgMain(`/coins/${id}/market_chart/range?vs_currency=usd&from=${start - 600}&to=${upTo}`)) as { prices?: [number, number][] };
        const pts = b.prices ?? [];
        const base = pts.find((p) => p[0] >= start * 1000) ?? pts[pts.length - 1];
        // Past the deadline, the first point at or after it; before then, the latest point.
        const last = end < now ? (pts.find((p) => p[0] >= end * 1000) ?? pts[pts.length - 1]) : pts[pts.length - 1];
        return { id, start: base?.[1] ?? null, now: last?.[1] ?? null, changePct: base && last ? (last[1] / base[1] - 1) * 100 : null };
      }),
    );
    return Response.json({ coins: series }, { headers: { "cache-control": "public, max-age=120" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
