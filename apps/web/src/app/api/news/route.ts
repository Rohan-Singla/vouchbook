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

/** Older headlines are dropped: a market page only wants what is moving the coin now. */
const MAX_AGE_SECS = 3 * 86400;

type Raw = {
      title: string;
      url: string;
      image?: string;
      author?: string;
      posted_at: string;
      type?: string;
      source_name?: string;
      related_coin_ids?: string[];
};

/**
 * CoinGecko's news feed (Analyst plan and up) for one market: all crypto, or ?coin=<id>[,<id>] for
 * up to two CoinGecko coin ids. Newest first, last three days only. The key stays here.
 */
export async function GET(req: NextRequest) {
  const coins = (req.nextUrl.searchParams.get("coin") ?? "").split(",").filter(Boolean);
  if (coins.length > 2 || !coins.every((c) => /^[a-z0-9-]{1,64}$/.test(c))) return NextResponse.json({ error: "bad coin id" }, { status: 400 });
  try {
    const pages = await Promise.all(
      (coins.length ? coins : [""]).map((c) => cgMain(`/news?per_page=20&page=1${c ? `&coin_id=${c}` : ""}`) as Promise<Raw[]>),
    );
    const since = Date.now() - MAX_AGE_SECS * 1000;
    const seen = new Set<string>();
    const articles: Article[] = pages
      .flatMap((raw) => (Array.isArray(raw) ? raw : []))
      .filter((a) => a.url?.startsWith("https://") && Date.parse(a.posted_at) >= since && !seen.has(a.url) && !!seen.add(a.url))
      .map((a) => ({
        title: a.title,
        url: a.url,
        image: a.image?.startsWith("https://assets.coingecko.com/") ? a.image : null,
        author: a.author ?? "",
        postedAt: a.posted_at,
        type: a.type === "guide" ? ("guide" as const) : ("news" as const),
        source: a.source_name ?? "",
        coins: a.related_coin_ids ?? [],
      }))
      .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));
    return NextResponse.json({ articles }, { headers: { "cache-control": "public, max-age=600" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
