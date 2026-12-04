import { NextResponse, type NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { MIN_LIVE_SECS_AT_LAUNCH, parsePrice } from "@backtake/shared";
import { cg, safeSegment } from "@/lib/coingecko";
import { addSubmission, listSubmissions } from "@/lib/submissions";
import { fetchPost, postId } from "@/lib/x";
import { verifiedXHandle, xLoginRequired } from "@/lib/x-auth";

const MIN_LIQUIDITY = 50_000;
const hitsByIp = new Map<string, number[]>();

/** Mine: ?wallet=<pubkey>. */
export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet") ?? "";
  const all = await listSubmissions();
  return NextResponse.json({ submissions: all.filter((s) => s.submitter === wallet).sort((a, b) => b.createdAt - a.createdAt) });
}

interface Body {
  post?: string;
  quote?: string;
  asset?: string;
  pool?: string;
  above?: string;
  side?: string;
  deadlineTs?: number;
  challengeMins?: number;
  windowMins?: number;
  submitter?: string;
}

/**
 * Submit a market for review. Runs every check the keeper will run before listing, except the
 * on-chain ones, so a reviewer only sees submissions that can actually open.
 */
export async function POST(req: NextRequest) {
  const now = Math.floor(Date.now() / 1000);
  // Every market is tied to a real X account, so a reviewer knows who asked for it.
  const submittedBy = await verifiedXHandle(req);
  if (xLoginRequired() && !submittedBy) return bad("log in with X to create a market", 401);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const hits = (hitsByIp.get(ip) ?? []).filter((t) => now - t < 3600);
  if (hits.length >= 10) return bad("too many submissions from this network; try again in an hour", 429);
  hitsByIp.set(ip, [...hits, now]);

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

  const asset = (b.asset ?? "").replace(/^\$/, "").toUpperCase();
  if (!/^[A-Z0-9]{1,16}$/.test(asset)) return bad("pick a token");
  if (!safeSegment(b.pool ?? "")) return bad("pick a pool");
  const side = b.side === "no" ? "no" : b.side === "yes" ? "yes" : null;
  if (!side) return bad("say whether the creator predicts above or below");

  let threshold;
  try {
    threshold = parsePrice(String(b.above ?? ""));
  } catch {
    return bad("the price level must be a plain positive number, like 67.5");
  }
  if (threshold.mantissa.toString().length > 8) return bad("use at most 8 significant digits for the price level");

  const challengeSecs = Math.round(Number(b.challengeMins) * 60);
  const windowSecs = Math.round(Number(b.windowMins ?? 5) * 60);
  const deadlineTs = Number(b.deadlineTs);
  if (!(challengeSecs >= 600 && challengeSecs <= 7 * 86400)) return bad("the pre-market must last between 10 minutes and 7 days");
  if (![60, 300, 600, 900].includes(windowSecs)) return bad("the resolution average must be 1, 5, 10 or 15 minutes");
  if (!Number.isInteger(deadlineTs) || deadlineTs % 60 !== 0) return bad("the deadline must be on a whole minute");
  if (deadlineTs > now + 90 * 86400) return bad("the deadline must be within 90 days");
  // Review takes time, so leave a day of slack on top of the on-chain launch rule.
  const live = deadlineTs - windowSecs - (now + challengeSecs);
  if (live < MIN_LIVE_SECS_AT_LAUNCH + 3600) return bad("leave at least an hour of live trading between the pre-market and the deadline, plus time for review");

  let pool: { name: string; liquidity: number; base: string };
  try {
    const p = (await cg(`/networks/solana/pools/${b.pool}?include=base_token`)) as {
      data?: { attributes?: Record<string, unknown> };
      included?: { type?: string; attributes?: { symbol?: string; coingecko_coin_id?: string | null } }[];
    };
    const base = p.included?.find((x) => x.type === "token")?.attributes;
    if (!base?.coingecko_coin_id) return bad("that pool's token is not a coin CoinGecko lists; pick the real token's pool");
    pool = {
      name: String(p.data?.attributes?.name ?? b.pool),
      liquidity: Number(p.data?.attributes?.reserve_in_usd ?? 0),
      base: (p.included?.find((x) => x.type === "token")?.attributes?.symbol ?? "").replace(/^\$/, "").toUpperCase(),
    };
  } catch {
    return bad("could not read that pool from CoinGecko");
  }
  if (pool.base !== asset) return bad(`${pool.name} prices ${pool.base || "another token"}, not ${asset}; pick a pool where ${asset} is the base`);
  if (pool.liquidity < MIN_LIQUIDITY) return bad(`${pool.name} has $${Math.round(pool.liquidity).toLocaleString()} of liquidity; the minimum is $50,000 so one trade cannot move the resolution price`);

  let submitter: string | null = null;
  if (b.submitter) {
    try {
      submitter = new PublicKey(b.submitter).toBase58();
    } catch {
      return bad("bad wallet");
    }
  }

  const quote = (b.quote ?? post.text).trim().slice(0, 280);
  if (Buffer.byteLength(quote) > 280) return bad("the quote is too long; keep it under 280 bytes");

  try {
    const row = await addSubmission({
      submitter,
      submittedBy,
      byCreator: !!submittedBy && submittedBy.toLowerCase() === post.author.handle.toLowerCase(),
      handle: post.author.handle,
      post: url,
      quote,
      asset,
      network: "solana",
      pool: b.pool!,
      poolName: pool.name,
      liquidityUsd: pool.liquidity,
      above: String(b.above),
      side,
      deadlineTs,
      challengeSecs,
      windowSecs,
      snapshot: post,
    });
    return NextResponse.json({ submission: row });
  } catch (e) {
    return bad((e as Error).message, 409);
  }
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
