import { NextResponse } from "next/server";
import { cgMain } from "@/lib/coingecko";

export interface Major {
  id: string;
  symbol: string;
  name: string;
  image: string;
  priceUsd: number;
  change24h: number | null;
  marketCap: number;
  /** Hourly prices over the last 7 days. */
  spark: number[];
}

/** BTC, ETH and SOL from CoinGecko's /coins/markets, with 7-day sparklines. The key stays here. */
export async function GET() {
  try {
    const rows = (await cgMain("/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana&sparkline=true&price_change_percentage=24h")) as {
      id: string;
      symbol: string;
      name: string;
      image: string;
      current_price: number;
      price_change_percentage_24h: number | null;
      market_cap: number;
      sparkline_in_7d?: { price?: number[] };
    }[];
    const majors: Major[] = rows.map((r) => ({
      id: r.id,
      symbol: r.symbol.toUpperCase(),
      name: r.name,
      image: r.image.startsWith("https://coin-images.coingecko.com/") ? r.image : "",
      priceUsd: r.current_price,
      change24h: r.price_change_percentage_24h,
      marketCap: r.market_cap,
      spark: r.sparkline_in_7d?.price ?? [],
    }));
    return NextResponse.json({ majors }, { headers: { "cache-control": "public, max-age=60" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
