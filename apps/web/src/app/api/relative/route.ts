import { NextResponse, type NextRequest } from "next/server";
import { cgMain } from "@/lib/coingecko";

/** ?ids=a,b&from=ts: each coin's USD price change since `from`, from CoinGecko's aggregated prices. */
export async function GET(req: NextRequest) {
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",");
  const from = Number(req.nextUrl.searchParams.get("from"));
  if (ids.length !== 2 || !ids.every((i) => /^[a-z0-9-]{1,64}$/.test(i)) || !Number.isInteger(from)) {
    return NextResponse.json({ error: "bad params" }, { status: 400 });
  }
  const now = Math.floor(Date.now() / 1000);
  const start = Math.min(from, now);
  try {
    const series = await Promise.all(
      ids.map(async (id) => {
        const b = (await cgMain(`/coins/${id}/market_chart/range?vs_currency=usd&from=${start - 3600}&to=${now}`)) as { prices?: [number, number][] };
        const pts = b.prices ?? [];
        const base = [...pts].reverse().find((p) => p[0] <= start * 1000) ?? pts[0];
        const last = pts[pts.length - 1];
        return { id, start: base?.[1] ?? null, now: last?.[1] ?? null, changePct: base && last ? (last[1] / base[1] - 1) * 100 : null };
      }),
    );
    return NextResponse.json({ coins: series }, { headers: { "cache-control": "public, max-age=120" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
