import { allow } from "@backtake/db";
import { bad, clientIp, query } from "../lib/http";
import { PublicKey } from "@solana/web3.js";
import { DEFAULT_MIN_TOTAL, fitBytes, isTrade, MAX_LIVE_SECS, MIN_LIVE_SECS_AT_LAUNCH, MIN_TOTALS, parsePrice, touchKind, usesPool, type MarketKind } from "@backtake/shared";
import { cg, cgMain, safeSegment } from "../lib/coingecko";
import { addSubmission, listSubmissions } from "../lib/submissions";
import { fetchPost, postId } from "../lib/x";
import { verifiedX, xLoginRequired } from "../lib/x-auth";

const MIN_LIQUIDITY = 50_000;
// One wick decides a "hit" market, so its pool must be much deeper.
const MIN_LIQUIDITY_HIT = 500_000;
const KINDS: MarketKind[] = ["above", "below", "range", "hit-high", "hit-low", "outperform", "fear-greed", "long", "short"];
// Markets without a pool stop trading an hour before the deadline.
const NO_POOL_WINDOW_SECS = 3600;

/** Mine: ?wallet=<pubkey>. */
export async function GET(req: Request) {
  const wallet = query(req).get("wallet") ?? "";
  return Response.json({ submissions: wallet ? await listSubmissions({ submitter: wallet }) : [] });
}

interface Body {
  post?: string;
  quote?: string;
  asset?: string;
  pool?: string;
  kind?: string;
  above?: string;
  upper?: string;
  side?: string;
  deadlineTs?: number;
  challengeMins?: number;
  windowMins?: number;
  minTotal?: number;
  submitter?: string;
}

/**
 * Submit a market for review. Runs every check the keeper will run before listing, except the
 * on-chain ones, so a reviewer only sees submissions that can actually open.
 */
export async function POST(req: Request) {
  const now = Math.floor(Date.now() / 1000);
  // Every market is tied to a real X account, so a reviewer knows who asked for it.
  const account = await verifiedX(req);
  const submittedBy = account?.handle ?? null;
  if (xLoginRequired() && !submittedBy) return bad("log in with X to create a market", 401);
  if (!(await allow(`submit:${clientIp(req)}`, 10, 3600))) return bad("too many submissions from this network; try again in an hour", 429);

  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return bad("bad request");
  }

  const id = postId(b.post ?? "");
  if (!id) return bad("paste a link to a post on x.com");
  const post = await fetchPost(id);
  if (!post) return bad("could not read that post; it must be public");
  const url = `https://x.com/${post.author.handle}/status/${id}`;
  // Anyone signed in with X can list any public call; a reviewer reads the post and keeps jokes and
  // sarcasm out. A listing by the post's author is marked confirmed by the creator.
  // Compared by X's numeric user id when the embed data has it: handles change and get reused.
  const isAuthor = post.author.id ? post.author.id === account?.id : submittedBy?.toLowerCase() === post.author.handle.toLowerCase();
  // Proven by id, the post's current handle is the right name to show; Privy's copy can be stale.
  const submittedByName = isAuthor && post.author.id ? post.author.handle : submittedBy;

  const kind = (b.kind ?? "above") as MarketKind;
  if (!KINDS.includes(kind)) return bad("pick a market type");
  const pooled = usesPool(kind);
  const side = b.side === "no" ? "no" : b.side === "yes" ? "yes" : null;
  if (!side) return bad("say which side the creator takes");

  let asset: string;
  let network = "solana";
  let poolId = b.pool ?? "";
  if (kind === "fear-greed") {
    asset = "FNG";
    network = "coingecko";
    poolId = "fear-and-greed";
  } else if (kind === "outperform") {
    // pool is "coinA,coinB" (CoinGecko coin ids), asset "SOL vs ETH".
    const ids = poolId.split(",");
    if (ids.length !== 2 || ids[0] === ids[1] || !ids.every((x) => /^[a-z0-9-]{1,30}$/.test(x))) return bad("pick two different coins");
    // The label is built from CoinGecko's symbols for these ids below, never taken from the request.
    asset = "";
  } else {
    asset = (b.asset ?? "").replace(/^\$/, "").toUpperCase();
    if (!/^[A-Z0-9]{1,16}$/.test(asset)) return bad("pick a token");
    if (!safeSegment(poolId)) return bad("pick a pool");
  }

  let threshold;
  const aboveStr = kind === "outperform" ? "1" : String(b.above ?? "").trim();
  try {
    threshold = parsePrice(aboveStr);
  } catch {
    return bad("the price level must be a plain positive number, like 67.5");
  }
  if (threshold.mantissa.toString().length > 8) return bad("use at most 8 significant digits for the price level");
  if (kind === "fear-greed" && !(/^\d{1,2}$/.test(aboveStr) && Number(aboveStr) >= 1 && Number(aboveStr) <= 99)) return bad("the index level must be a whole number from 1 to 99");
  let upperStr: string | undefined;
  if (kind === "range") {
    upperStr = String(b.upper ?? "").trim();
    try {
      if (parsePrice(upperStr).mantissa.toString().length > 8) return bad("use at most 8 significant digits for the upper line");
    } catch {
      return bad("the upper line must be a plain positive number");
    }
    if (!(Number(upperStr) > Number(aboveStr))) return bad("the upper line must be above the lower line");
  }
  // A trade's take profit is the line; its stop travels in `upper`, the second line.
  if (isTrade(kind)) {
    upperStr = String(b.upper ?? "").trim();
    try {
      if (parsePrice(upperStr).mantissa.toString().length > 8) return bad("use at most 8 significant digits for the stop");
    } catch {
      return bad("the stop must be a plain positive number");
    }
    if (kind === "long" && !(Number(upperStr) < Number(aboveStr))) return bad("a long's stop must be below its take profit");
    if (kind === "short" && !(Number(upperStr) > Number(aboveStr))) return bad("a short's stop must be above its take profit");
  }

  const challengeSecs = Math.round(Number(b.challengeMins) * 60);
  const windowSecs = pooled ? Math.round(Number(b.windowMins ?? 5) * 60) : NO_POOL_WINDOW_SECS;
  const deadlineTs = Number(b.deadlineTs);
  if (!(challengeSecs >= 600 && challengeSecs <= 7 * 86400)) return bad("the pre-market must last between 10 minutes and 7 days");
  if (pooled && ![60, 300, 600, 900].includes(windowSecs)) return bad("the resolution average must be 1, 5, 10 or 15 minutes");
  const minTotal = Number(b.minTotal ?? DEFAULT_MIN_TOTAL);
  if (!(MIN_TOTALS as readonly number[]).includes(minTotal)) return bad(`the minimum to go live must be one of ${MIN_TOTALS.join(", ")} mUSDC`);
  if (!Number.isInteger(deadlineTs) || deadlineTs % 60 !== 0) return bad("the deadline must be on a whole minute");
  if (kind === "fear-greed" && deadlineTs % 86400 !== 0) return bad("a Fear & Greed market ends at 00:00 UTC, the end of the day it is about");
  // Review takes time, so leave a day of slack on top of the on-chain launch rule.
  const live = deadlineTs - windowSecs - (now + challengeSecs);
  if (live < MIN_LIVE_SECS_AT_LAUNCH + 3600) return bad("leave at least an hour of live trading between the pre-market and the deadline, plus time for review");
  if (live > MAX_LIVE_SECS) return bad("live trading can last at most 30 days after the pre-market; pick an earlier deadline or a longer pre-market");

  let pool: { name: string; liquidity: number; base: string; price?: number };
  if (kind === "fear-greed") {
    pool = { name: "CoinGecko Fear & Greed index", liquidity: 0, base: "FNG" };
  } else if (kind === "outperform") {
    try {
      const coins = (await cgMain(`/coins/markets?vs_currency=usd&ids=${poolId}`)) as { id: string; symbol: string; current_price: number | null }[];
      const ids = poolId.split(",");
      const sym = ids.map((id) => coins.find((c) => c.id === id));
      const missing = ids.find((id, i) => !sym[i]?.current_price);
      if (missing) return bad(`CoinGecko has no price for ${missing}`);
      asset = sym.map((c) => c!.symbol.toUpperCase()).join(" vs ");
    } catch {
      return bad("could not check those coins on CoinGecko");
    }
    if (!/^[A-Z0-9]{1,6} vs [A-Z0-9]{1,6}$/.test(asset)) return bad("those tickers are too long for a race market; pick coins with tickers of 6 characters or fewer");
    pool = { name: `CoinGecko prices: ${poolId.replace(",", " vs ")}`, liquidity: 0, base: asset };
  } else {
    try {
      const p = (await cg(`/networks/solana/pools/${poolId}?include=base_token`)) as {
        data?: { attributes?: Record<string, unknown> };
        included?: { type?: string; attributes?: { symbol?: string; coingecko_coin_id?: string | null } }[];
      };
      const base = p.included?.find((x) => x.type === "token")?.attributes;
      if (!base?.coingecko_coin_id) return bad("that pool's token is not a coin CoinGecko lists; pick the real token's pool");
      pool = {
        name: String(p.data?.attributes?.name ?? poolId),
        liquidity: Number(p.data?.attributes?.reserve_in_usd ?? 0),
        price: Number(p.data?.attributes?.base_token_price_usd ?? NaN),
        base: (p.included?.find((x) => x.type === "token")?.attributes?.symbol ?? "").replace(/^\$/, "").toUpperCase(),
      };
    } catch {
      return bad("could not read that pool from CoinGecko");
    }
    if (pool.base !== asset) return bad(`${pool.name} prices ${pool.base || "another token"}, not ${asset}; pick a pool where ${asset} is the base`);
    // A hit line already behind the price would be decided by the first candle.
    if (kind === "hit-high" && !(Number(aboveStr) > (pool.price ?? NaN))) return bad(`a hit line must be above the current price ($${pool.price})`);
    if (kind === "hit-low" && !(Number(aboveStr) < (pool.price ?? NaN))) return bad(`a drop-to line must be below the current price ($${pool.price})`);
    const [tp, sl, px] = [Number(aboveStr), Number(upperStr), pool.price ?? NaN];
    if (kind === "long" && !(tp > px && sl < px)) return bad(`a long needs its take profit above and its stop below the current price ($${pool.price})`);
    if (kind === "short" && !(tp < px && sl > px)) return bad(`a short needs its take profit below and its stop above the current price ($${pool.price})`);
    const min = touchKind(kind) ? MIN_LIQUIDITY_HIT : MIN_LIQUIDITY;
    if (pool.liquidity < min) {
      return bad(`${pool.name} has $${Math.round(pool.liquidity).toLocaleString()} of liquidity; the minimum for this market type is $${min.toLocaleString()} so one trade cannot move the resolution price`);
    }
  }

  let submitter: string | null = null;
  if (b.submitter) {
    try {
      submitter = new PublicKey(b.submitter).toBase58();
    } catch {
      return bad("bad wallet");
    }
  }

  // Trimmed by bytes, not characters: emoji and symbols are several bytes each on chain.
  const quote = fitBytes((b.quote ?? post.text).trim());

  try {
    const row = await addSubmission({
      submitter,
      submittedBy: submittedByName,
      byCreator: !!submittedBy && isAuthor,
      handle: post.author.handle,
      post: url,
      quote,
      asset,
      network,
      pool: poolId,
      poolName: pool.name,
      liquidityUsd: pool.liquidity,
      kind,
      above: aboveStr,
      ...(upperStr ? { upper: upperStr } : {}),
      side,
      deadlineTs,
      challengeSecs,
      windowSecs,
      minTotal,
      snapshot: post,
    });
    return Response.json({ submission: row });
  } catch (e) {
    return bad((e as Error).message, 409);
  }
}
