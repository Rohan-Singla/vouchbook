import { NextResponse, type NextRequest } from "next/server";
import { cg, safeSegment } from "@/lib/coingecko";

/** 1-minute closes for a pool: [[ts, close], ...] oldest first. ?network&pool&before&limit */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const network = q.get("network") ?? "";
  const pool = q.get("pool") ?? "";
  const before = Number(q.get("before") ?? Math.floor(Date.now() / 1000));
  const limit = Math.min(Number(q.get("limit") ?? 120), 1000);
  if (!safeSegment(network) || !safeSegment(pool) || !Number.isFinite(before) || !(limit > 0)) {
    return NextResponse.json({ error: "bad params" }, { status: 400 });
  }
  try {
    const body = (await cg(
      `/networks/${network}/pools/${pool}/ohlcv/minute?aggregate=1&currency=usd&limit=${limit}&before_timestamp=${before}`,
    )) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
    const rows = body.data?.attributes?.ohlcv_list ?? [];
    const closes = rows.map((r) => [r[0], r[4]] as const).sort((a, b) => a[0] - b[0]);
    return NextResponse.json({ closes }, { headers: { "cache-control": "public, max-age=20" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
