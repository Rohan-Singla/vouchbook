import { query } from "../lib/http";
import { cg, safeSegment } from "../lib/coingecko";

// CoinGecko on-chain OHLCV: the aggregates each timeframe accepts.
const AGGREGATES: Record<string, number[]> = { minute: [1, 5, 15], hour: [1, 4, 12], day: [1] };

/** Closes for a pool: [[ts, close], ...] oldest first. ?network&pool&timeframe&aggregate&before&limit */
export async function GET(req: Request) {
  const q = query(req);
  const network = q.get("network") ?? "";
  const pool = q.get("pool") ?? "";
  const timeframe = q.get("timeframe") ?? "minute";
  const aggregate = Number(q.get("aggregate") ?? 1);
  // Rounded down to the minute so viewers of the same chart share one cached upstream call.
  const before = Math.floor(Number(q.get("before") ?? Date.now() / 1000) / 60) * 60;
  const limit = Math.min(Number(q.get("limit") ?? 120), 1000);
  if (
    !safeSegment(network) ||
    !safeSegment(pool) ||
    !AGGREGATES[timeframe]?.includes(aggregate) ||
    !Number.isFinite(before) ||
    !(limit > 0)
  ) {
    return Response.json({ error: "bad params" }, { status: 400 });
  }
  try {
    const body = (await cg(
      `/networks/${network}/pools/${pool}/ohlcv/${timeframe}?aggregate=${aggregate}&currency=usd&token=base&limit=${limit}&before_timestamp=${Math.floor(before)}`,
    )) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
    const rows = body.data?.attributes?.ohlcv_list ?? [];
    const closes = rows.map((r) => [r[0], r[4]] as const).sort((a, b) => a[0] - b[0]);
    return Response.json({ closes }, { headers: { "cache-control": "public, max-age=20" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
