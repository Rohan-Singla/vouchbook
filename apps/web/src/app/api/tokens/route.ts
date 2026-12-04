import { NextResponse, type NextRequest } from "next/server";
import { cg } from "@/lib/coingecko";

export interface PoolHit {
  pool: string;
  name: string;
  dex: string | null;
  symbol: string;
  priceUsd: number;
  liquidityUsd: number;
  volume24hUsd: number;
  imageUrl: string | null;
  /** CoinGecko coin id of the base token; null for tokens CoinGecko has not listed (often copycats). */
  coinId: string | null;
  mint: string;
}

/**
 * Token search for market submissions: CoinGecko on-chain pool search on Solana, keeping pools
 * where the token is the base (settlement reads the base token's price), deepest first.
 */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().replace(/^\$/, "");
  if (!/^[A-Za-z0-9 ._-]{1,40}$/.test(q)) return NextResponse.json({ error: "bad query" }, { status: 400 });
  try {
    const body = (await cg(`/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token,dex`)) as {
      data?: { attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id?: string } }> }[];
      included?: { id?: string; type?: string; attributes?: { symbol?: string; image_url?: string; name?: string; coingecko_coin_id?: string | null; address?: string } }[];
    };
    const tokens = new Map((body.included ?? []).filter((x) => x.type === "token").map((x) => [x.id, x.attributes ?? {}]));
    const hits: PoolHit[] = (body.data ?? []).flatMap((p) => {
      const a = p.attributes ?? {};
      const base = tokens.get(p.relationships?.base_token?.data?.id);
      if (!base?.symbol) return [];
      const img = base.image_url && base.image_url !== "missing.png" && base.image_url.startsWith("https://") ? base.image_url : null;
      return [
        {
          pool: String(a.address),
          name: String(a.name),
          dex: p.relationships?.dex?.data?.id ?? null,
          symbol: base.symbol.replace(/^\$/, "").toUpperCase(),
          priceUsd: Number(a.base_token_price_usd),
          liquidityUsd: Number(a.reserve_in_usd),
          volume24hUsd: Number((a.volume_usd as Record<string, string> | undefined)?.h24),
          imageUrl: img,
          coinId: base.coingecko_coin_id ?? null,
          mint: base.address ?? "",
        },
      ];
    });
    // Listed coins first, then deepest: an unlisted token with the same ticker is usually a copycat.
    hits.sort((x, y) => Number(!!y.coinId) - Number(!!x.coinId) || y.liquidityUsd - x.liquidityUsd);
    return NextResponse.json({ pools: hits.slice(0, 12) }, { headers: { "cache-control": "public, max-age=120" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
