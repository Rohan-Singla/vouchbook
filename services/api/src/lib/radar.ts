import { pg } from "@backtake/db";
import { parseCall } from "./call-parse";
import { cgMain } from "./coingecko";

/** One creator's timeline is read per tick, the least recently read first. */
const TICK_MS = Number(process.env.RADAR_TICK_MS ?? 120_000);
/** Older posts are not worth a market: the call is stale by the time it lists. */
const MAX_AGE_SECS = 3 * 86400;
/** A "target" this far from the live price is a typo, a market cap or another coin. */
const MIN_RATIO = 0.33;
const MAX_RATIO = 4;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), "radar:", ...a);

/** CoinGecko ids for the coins people call most, so they need no search. */
const IDS: Record<string, string> = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana", JUP: "jupiter-exchange-solana", BONK: "bonk", WIF: "dogwifcoin" };

/** The coin's CoinGecko id and live USD price, or null when CoinGecko does not know the ticker. */
async function priceOf(symbol: string): Promise<{ id: string; usd: number } | null> {
  let id = IDS[symbol];
  if (!id) {
    const found = (await cgMain(`/search?query=${encodeURIComponent(symbol)}`, 86400)) as {
      coins?: { id: string; symbol: string; market_cap_rank: number | null }[];
    };
    // The best-ranked coin with exactly this ticker; tickers are not unique.
    const match = (found.coins ?? [])
      .filter((c) => c.symbol.toUpperCase() === symbol && c.market_cap_rank)
      .sort((a, b) => a.market_cap_rank! - b.market_cap_rank!)[0];
    if (!match) return null;
    id = match.id;
  }
  const p = (await cgMain(`/simple/price?ids=${id}&vs_currencies=usd`, 300)) as Record<string, { usd?: number }>;
  const usd = p[id]?.usd;
  return usd ? { id, usd } : null;
}

interface Tweet {
  id_str?: string;
  created_at?: string;
  full_text?: string;
  text?: string;
  favorite_count?: number;
  in_reply_to_status_id_str?: string | null;
  user?: { screen_name?: string };
}

/** A creator's recent original posts (no retweets, no replies) from X's public embed timeline. */
/** X serves post text HTML-escaped ("&gt;", "&amp;"); "$SOL > 200" only parses once decoded. */
const unescapeHtml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

async function timeline(handle: string): Promise<Tweet[]> {
  const res = await fetch(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}`, {
    headers: { "user-agent": "Mozilla/5.0", accept: "text/html" },
  });
  if (!res.ok) throw new Error(`X returned ${res.status}`);
  const json = (await res.text()).match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
  if (!json) return [];
  const entries = (JSON.parse(json) as { props?: { pageProps?: { timeline?: { entries?: { content?: { tweet?: Tweet } }[] } } } }).props?.pageProps?.timeline
    ?.entries ?? [];
  return entries
    .map((e) => e.content?.tweet)
    .filter(
      (t): t is Tweet =>
        !!t?.id_str &&
        t.user?.screen_name?.toLowerCase() === handle.toLowerCase() &&
        !t.in_reply_to_status_id_str &&
        !(t.full_text ?? t.text ?? "").startsWith("RT @"),
    );
}

/** Read the next creator's timeline and store any new price calls. Returns how many were found. */
export async function scanNext(): Promise<number> {
  const [c] = await pg()`SELECT handle FROM radar_creators ORDER BY last_checked_at NULLS FIRST LIMIT 1`;
  if (!c) return 0;
  await pg()`UPDATE radar_creators SET last_checked_at = now() WHERE handle = ${c.handle}`;
  const now = Date.now() / 1000;
  let found = 0;
  for (const t of await timeline(c.handle)) {
    const postedAt = Date.parse(t.created_at ?? "") / 1000;
    if (!(now - postedAt < MAX_AGE_SECS)) continue;
    const text = unescapeHtml(t.full_text ?? t.text ?? "").replace(/https:\/\/t\.co\/\S+/g, "").trim();
    const call = parseCall(text, postedAt);
    if (!call) continue;
    const price = await priceOf(call.asset).catch(() => null);
    if (!price) continue;
    const ratio = call.target / price.usd;
    if (ratio < MIN_RATIO || ratio > MAX_RATIO) continue;
    const up = call.direction ? call.direction === "up" : call.target > price.usd;
    // "Drops to 190" with the price at 150 is already true: a misread, not a call worth listing.
    if (call.style === "touch" && call.direction && up !== call.target > price.usd) continue;
    const kind = call.style === "line" ? (up ? "above" : "below") : up ? "hit-high" : "hit-low";
    const handle = t.user!.screen_name!;
    const rows = await pg()`
      INSERT INTO radar_calls (post_id, handle, url, text, posted_at, likes, asset, coin_id, target, price_then, kind, horizon, deadline_ts)
      VALUES (${t.id_str!}, ${handle}, ${`https://x.com/${handle}/status/${t.id_str}`}, ${text.slice(0, 600)}, to_timestamp(${postedAt}),
        ${t.favorite_count ?? 0}, ${call.asset}, ${price.id}, ${String(call.target)}, ${price.usd}, ${kind}, ${call.horizon}, ${call.deadlineTs})
      ON CONFLICT (post_id) DO UPDATE SET likes = EXCLUDED.likes
      RETURNING (xmax = 0) AS inserted`;
    if (rows[0]?.inserted) found++;
  }
  if (found) log(`@${c.handle}: ${found} new call${found === 1 ? "" : "s"}`);
  return found;
}

/** Started by the API when RADAR=1, so only one process on the machine scans. */
export function startRadar() {
  log(`scanning one creator every ${TICK_MS / 1000}s`);
  const tick = () => scanNext().catch((e) => log("scan failed:", (e as Error).message));
  setTimeout(tick, 10_000);
  setInterval(tick, TICK_MS);
}
