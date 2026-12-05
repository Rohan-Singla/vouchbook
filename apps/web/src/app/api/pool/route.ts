import { NextResponse, type NextRequest } from "next/server";
import { cg, safeSegment } from "@/lib/coingecko";

/** Pool facts shown next to a take: name, DEX, liquidity, 24h volume, current price. */
export async function GET(req: NextRequest) {
  const network = req.nextUrl.searchParams.get("network") ?? "";
  const pool = req.nextUrl.searchParams.get("pool") ?? "";
  if (!safeSegment(network) || !safeSegment(pool)) return NextResponse.json({ error: "bad params" }, { status: 400 });
  try {
    const body = (await cg(`/networks/${network}/pools/${pool}?include=dex,base_token`)) as {
      data?: { attributes?: Record<string, unknown>; relationships?: { dex?: { data?: { id?: string } } } };
      included?: { type?: string; attributes?: { image_url?: string; coingecko_coin_id?: string | null } }[];
    };
    const token = body.included?.find((x) => x.type === "token")?.attributes;
    const image = token?.image_url;
    const a = body.data?.attributes ?? {};
    return NextResponse.json(
      {
        name: a.name,
        dex: body.data?.relationships?.dex?.data?.id,
        priceUsd: Number(a.base_token_price_usd),
        liquidityUsd: Number(a.reserve_in_usd),
        volume24hUsd: Number((a.volume_usd as Record<string, string> | undefined)?.h24),
        change24h: Number((a.price_change_percentage as Record<string, string> | undefined)?.h24),
        coinId: token?.coingecko_coin_id ?? null,
        imageUrl: image && image !== "missing.png" && image.startsWith("https://") ? image : null,
      },
      { headers: { "cache-control": "public, max-age=300" } },
    );
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
