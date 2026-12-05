import { NextResponse, type NextRequest } from "next/server";
import { cgMain } from "@/lib/coingecko";

export interface Article {
  title: string;
  url: string;
  image: string | null;
  author: string;
  postedAt: string;
  type: "news" | "guide";
  source: string;
  coins: string[];
}

/** CoinGecko's news feed (Analyst plan and up), all crypto or ?coin=<coingecko id>. The key stays here. */
export async function GET(req: NextRequest) {
  const coin = req.nextUrl.searchParams.get("coin") ?? "";
  const page = Math.min(20, Math.max(1, Number(req.nextUrl.searchParams.get("page") ?? 1) || 1));
  if (coin && !/^[a-z0-9-]{1,64}$/.test(coin)) return NextResponse.json({ error: "bad coin id" }, { status: 400 });
  try {
    const raw = (await cgMain(`/news?per_page=20&page=${page}${coin ? `&coin_id=${coin}` : ""}`)) as {
      title: string;
      url: string;
      image?: string;
      author?: string;
      posted_at: string;
      type?: string;
      source_name?: string;
      related_coin_ids?: string[];
    }[];
    const articles: Article[] = (Array.isArray(raw) ? raw : [])
      .filter((a) => a.url?.startsWith("https://"))
      .map((a) => ({
        title: a.title,
        url: a.url,
        image: a.image?.startsWith("https://assets.coingecko.com/") ? a.image : null,
        author: a.author ?? "",
        postedAt: a.posted_at,
        type: a.type === "guide" ? "guide" : "news",
        source: a.source_name ?? "",
        coins: a.related_coin_ids ?? [],
      }));
    return NextResponse.json({ articles }, { headers: { "cache-control": "public, max-age=600" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
