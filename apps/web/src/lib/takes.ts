import { BN } from "@anchor-lang/core";
import { canonicalToken } from "./palette";
import { PublicKey } from "@solana/web3.js";
import { comparatorFromChain, kindOf, questionText, sourceFromChain, type Comparator, type MarketKind, type Price, type PriceSource } from "@backtake/shared";
import type { registryReader } from "./chain";

export type Phase =
  | "challenge" // backing / fading open
  | "launching" // pre-market over, the opening auction is settling
  | "live" // order-book trading
  | "observing" // trading closed, price window running
  | "resolving" // deadline passed, waiting on the resolver
  | "resolved"
  | "refunded"
  | "void"
  | "cancelled";

export interface Take {
  id: number;
  pda: PublicKey;
  handle: string;
  /** The creator's words, as posted. Empty on takes registered before the field existed. */
  quote: string;
  postUrl: string;
  confirmed: boolean;
  creatorWallet: PublicKey | null;
  creatorSide: "yes" | "no";
  /** The coin as people say it: "BTC" for a cbBTC pool, "ETH" for WETH. Display only. */
  asset: string;
  /** The ticker written on-chain (the pool's base token), which the terms hash covers. */
  assetRaw: string;
  network: string;
  pool: string;
  /** Market type, derived from the price source and comparison on chain. */
  kind: MarketKind;
  comparator: Comparator;
  priceSource: PriceSource;
  threshold: Price;
  /** Upper line of a range market. */
  upper: Price | null;
  windowSecs: number;
  commitEndTs: number;
  tradingEndTs: number;
  deadlineTs: number;
  createdAt: number;
  betVault: PublicKey;
  termsHash: Uint8Array;
  resolution: {
    observed: Price;
    outcome: "yes" | "no";
    evidenceUri: string;
    evidenceHash: Uint8Array;
    resolvedAt: number;
  } | null;
  /** The take's market on the order-book exchange. */
  book: BookState;
  /** Last traded Yes price (live), or where the opening auction stands (pre-market). */
  yesPrice: number | null;
  /** mUSDC of live trading, each trade counted once at its price: the base of the creator fee. */
  tradedUsdc: number;
  /** Stakes in mUSDC. */
  backTotal: number;
  fadeTotal: number;
  /** Registry status; `phase` is derived from it plus the clock. */
  status: string;
  phase: Phase;
}

/** A take's exchange market. Shares and mUSDC in whole units. */
export interface BookState {
  /** The exchange Market account; orders are signed for it. */
  market: PublicKey;
  /** On chain: auction until the opening auction settles, then live, then resolved or void. */
  phase: "auction" | "live" | "resolved" | "void";
  /** The matcher's view: "refunded" when the auction missed the minimum. */
  matcherPhase: string | null;
  minTotal: number;
  /** Yes/No pairs outstanding, each backed by 1 mUSDC. */
  pairs: number;
  volume: number;
  /** Taker fees so far; half go to the creator and pre-market winners at resolution. */
  feePot: number;
  auctionYes: number;
  auctionNo: number;
  clearingYesPrice: number | null;
  outcome: "yes" | "no" | null;
  creator: PublicKey | null;
  creatorCut: number;
  winnersCut: number;
}

const variant = (e: object) => Object.keys(e)[0];
const num = (b: BN) => b.toNumber();
const price = (p: { mantissa: BN; expo: number }): Price => ({ mantissa: BigInt(p.mantissa.toString()), expo: p.expo });

export function phaseOf(status: string, b: BookState, commitEnd: number, tradingEnd: number, deadline: number, now: number): Phase {
  if (status !== "open") return status as Phase;
  if (b.phase === "auction") return now < commitEnd ? "challenge" : b.matcherPhase === "refunded" ? "refunded" : "launching";
  if (now < tradingEnd) return "live";
  if (now < deadline) return "observing";
  return "resolving";
}

const takeAddress = (programId: PublicKey, id: number) => {
  const seed = new Uint8Array(8);
  new DataView(seed.buffer).setBigUint64(0, BigInt(id), true);
  return PublicKey.findProgramAddressSync([new TextEncoder().encode("take"), seed], programId)[0];
};

/** Where the API is: same-origin in the browser (Next rewrites /api), direct on the server. */
const apiBase = () => (typeof window !== "undefined" ? "" : (process.env.API_URL ?? "http://localhost:4000"));

/**
 * All takes with their exchange market, from the API (the projector keeps them in step with the
 * chain), so a page view costs no RPC calls however many people are looking.
 */
export async function fetchTakes(): Promise<Take[]> {
  const res = await fetch(`${apiBase()}/api/markets`, { cache: "no-store" });
  if (!res.ok) throw new Error(`markets HTTP ${res.status}`);
  const { markets } = (await res.json()) as { markets: ApiMarket[] };
  const now = Math.floor(Date.now() / 1000);
  return markets.flatMap((m) => fromApi(m, now)).sort((a, b) => b.createdAt - a.createdAt);
}

/** One take by id, or null. Used server-side for share images. */
export async function fetchTake(id: number): Promise<Take | null> {
  const res = await fetch(`${apiBase()}/api/markets?id=${id}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`market HTTP ${res.status}`);
  const { market } = (await res.json()) as { market: ApiMarket };
  return fromApi(market, Math.floor(Date.now() / 1000))[0] ?? null;
}

/** A market as /api/markets serves it: the decoded accounts with big integers as strings and keys as base58. */
interface ApiMarket {
  id: number;
  pda: string;
  take: Record<string, unknown>;
  exchange: Record<string, unknown> | null;
  yesPrice: number | null;
  backTotal: number;
  fadeTotal: number;
}

// Text fields that can look numeric (a handle or quote of digits) and must stay strings.
const TEXT = new Set(["creatorHandle", "postUrl", "quote", "assetSymbol", "network", "pool", "evidenceUri"]);
const KEYS = new Set(["creatorWallet", "betVault", "creator"]);

/** Turns the API's JSON back into what Anchor decodes: BN for big integers, PublicKey for addresses. */
function revive(v: unknown, key = ""): unknown {
  if (v === null || typeof v !== "object") {
    if (typeof v !== "string" || TEXT.has(key)) return v;
    if (KEYS.has(key)) return new PublicKey(v);
    return /^-?\d+$/.test(v) ? new BN(v) : v;
  }
  if (Array.isArray(v)) return v.map((x) => revive(x, key));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x, k)]));
}

/** All mUSDC a market has seen: pre-market stakes (filled ones once the auction clears) plus live trading. */
export const volumeOf = (t: Pick<Take, "backTotal" | "fadeTotal" | "tradedUsdc">) => t.backTotal + t.fadeTotal + t.tradedUsdc;

function fromApi(m: ApiMarket, now: number): Take[] {
  if (!m.exchange) return [];
  const take = revive(m.take) as RawTake["account"];
  const e = revive(m.exchange) as Record<string, unknown> & { book: { phase: string; clearingBps: number | null; minTotal: number } | null };
  const units = (v: unknown) => num(v as BN) / 1e6;
  const book: BookState = {
    market: take.betVault,
    phase: variant(e.phase as object) as BookState["phase"],
    matcherPhase: e.book?.phase ?? null,
    minTotal: e.book?.minTotal ?? 0,
    pairs: units(e.pairs),
    volume: units(e.volume),
    feePot: units(e.feePot),
    auctionYes: units(e.auctionYes),
    auctionNo: units(e.auctionNo),
    clearingYesPrice: e.book?.clearingBps ? e.book.clearingBps / 10_000 : null,
    outcome: e.outcome ? (variant(e.outcome as object) as "yes" | "no") : null,
    creator: (e.creator as PublicKey | null) ?? null,
    creatorCut: units(e.creatorCut),
    winnersCut: units(e.winnersCut),
  };
  return [{ ...buildTake(new PublicKey(m.pda), take, book, num(e.tradingEndTs as BN), now), yesPrice: m.yesPrice, backTotal: m.backTotal, fadeTotal: m.fadeTotal, tradedUsdc: Math.max(0, book.volume - book.auctionYes) }];
}

type RawTake = { publicKey: PublicKey; account: NonNullable<Awaited<ReturnType<ReturnType<typeof registryReader>["account"]["take"]["fetch"]>>> };

function buildTake(publicKey: PublicKey, t: RawTake["account"], book: BookState, tradingEnd: number, now: number): Omit<Take, "tradedUsdc" | "yesPrice" | "backTotal" | "fadeTotal"> {
  const creatorSide = variant(t.creatorSide) as "yes" | "no";
  const { comparator, upper } = comparatorFromChain(t.comparator);
  const priceSource = sourceFromChain(t.priceSource);
  return {
    id: num(t.id),
    pda: publicKey,
    handle: t.creatorHandle,
    quote: t.quote,
    postUrl: t.postUrl,
    confirmed: variant(t.mode) === "confirmed",
    creatorWallet: t.creatorWallet,
    creatorSide,
    asset: canonicalToken(t.assetSymbol),
    assetRaw: t.assetSymbol,
    network: t.network,
    pool: t.pool,
    kind: kindOf(priceSource, comparator),
    comparator,
    priceSource,
    threshold: price(t.threshold),
    upper,
    windowSecs: t.observationWindowSecs,
    commitEndTs: num(t.commitEndTs),
    tradingEndTs: tradingEnd,
    deadlineTs: num(t.deadlineTs),
    createdAt: num(t.createdAt),
    betVault: t.betVault,
    termsHash: Uint8Array.from(t.termsHash),
    resolution: t.resolution
      ? {
          observed: price(t.resolution.observed),
          outcome: variant(t.resolution.outcome) as "yes" | "no",
          evidenceUri: t.resolution.evidenceUri,
          evidenceHash: Uint8Array.from(t.resolution.evidenceHash),
          resolvedAt: num(t.resolution.resolvedAt),
        }
      : null,
    book,
    status: variant(t.status),
    phase: phaseOf(variant(t.status), book, num(t.commitEndTs), tradingEnd, num(t.deadlineTs), now),
  };
}

/** The outcome for an action on a take. Back = the creator's side. */
export const sideFor = (take: Take, action: "back" | "fade"): "yes" | "no" =>
  action === "back" ? take.creatorSide : take.creatorSide === "yes" ? "no" : "yes";

/** Probability the creator is right: the last Yes price, or the pre-market's stakes before any trade. */
export function backOdds(take: Take): number | null {
  const yesP =
    take.yesPrice ??
    (take.backTotal + take.fadeTotal > 0 ? (take.creatorSide === "yes" ? take.backTotal : take.fadeTotal) / (take.backTotal + take.fadeTotal) : null);
  if (yesP === null) return null;
  return take.creatorSide === "yes" ? yesP : 1 - yesP;
}

/** Re-derive the phase for the current second, between chain refreshes. */
export const atTime = (t: Take, now: number): Take => {
  const phase = phaseOf(t.status, t.book, t.commitEndTs, t.tradingEndTs, t.deadlineTs, now);
  return phase === t.phase ? t : { ...t, phase };
};

/** The market as a question, e.g. "Will SOL be above $67 on Dec 4, 8:15 PM IST?" */
export const questionOf = (t: Take, usd: (p: Price) => string, when: (ts: number) => string) => questionText(t, usd, when);

/** What the creator claimed, in plain words. */
export const creatorClaim = (t: Take) => (t.creatorSide === "yes" ? "says Yes" : "says No");
