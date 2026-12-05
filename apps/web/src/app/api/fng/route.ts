import { NextResponse } from "next/server";
import { cgMain } from "@/lib/coingecko";

/** CoinGecko's Fear and Greed index, last 30 days: [[day start ms, value, label], ...]. */
export async function GET() {
  try {
    const body = (await cgMain("/global/fear_and_greed_chart?days=30")) as { fear_and_greed?: [number, number, string][] };
    return NextResponse.json({ points: body.fear_and_greed ?? [] }, { headers: { "cache-control": "public, max-age=1800" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
