import { BN } from "@anchor-lang/core";
import { canonicalToken } from "./palette";
import { PublicKey } from "@solana/web3.js";
import type { BetVaultAccount, MarketAccount } from "@pm-amm/sdk";
import { comparatorFromChain, kindOf, questionText, sourceFromChain, stopFromChain, type Comparator, type MarketKind, type Price, type PriceSource } from "@backtake/shared";
import type { registryReader } from "./chain";
import { marketState, type MarketState } from "./pm-amm/pm-amm-helpers";

export type Phase =
  | "challenge" // backing / fading open
  | "launching" // challenge closed, keeper about to open the market
  | "live" // AMM trading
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
  /** A long or short's stop; its take profit is `threshold`. */
  stop: Price | null;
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
  vault: BetVaultAccount;
  market: MarketAccount | null;
  marketState: MarketState | null;
  /** mUSDC of live trading (buys and sells), the base of the creator fee. */
  tradedUsdc: number;
  /** Stakes in mUSDC. */
  backTotal: number;
  fadeTotal: number;
  /** Registry status; `phase` is derived from it plus the clock. */
  status: string;
  phase: Phase;
}

const variant = (e: object) => Object.keys(e)[0];
const num = (b: BN) => b.toNumber();
const price = (p: { mantissa: BN; expo: number }): Price => ({ mantissa: BigInt(p.mantissa.toString()), expo: p.expo });

export function phaseOf(status: string, v: BetVaultAccount, commitEnd: number, tradingEnd: number, deadline: number, now: number): Phase {
  if (status !== "open") return status as Phase;
  if (!v.launched) return now < commitEnd ? "challenge" : "launching";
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
export const apiBase = () => (typeof window !== "undefined" ? "" : (process.env.API_URL ?? "http://localhost:4000"));

/**
 * All takes with their vault and market, from the API (the projector keeps them in step with the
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
export async function fetchTake(id: number, headers: Record<string, string> = {}): Promise<Take | null> {
  const res = await fetch(`${apiBase()}/api/markets?id=${id}`, { cache: "no-store", headers });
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
  vault: Record<string, unknown> | null;
  market: Record<string, unknown> | null;
  traded?: number;
}

// Text fields that can look numeric (a handle or quote of digits) and must stay strings.
const TEXT = new Set(["creatorHandle", "postUrl", "quote", "assetSymbol", "network", "pool", "evidenceUri"]);
const KEYS = new Set(["creatorWallet", "betVault", "authority", "resolver", "collateralMint", "market", "allowlist", "yesMint", "noMint", "vault", "group"]);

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

function fromApi(m: ApiMarket, now: number): Take[] {
  if (!m.vault) return [];
  const take = revive(m.take) as RawTake["account"];
  const vault = revive(m.vault) as BetVaultAccount;
  const market = m.market ? (revive(m.market) as MarketAccount) : null;
  return [{ ...buildTake(new PublicKey(m.pda), take, vault, vault.launched ? market : null, now), tradedUsdc: m.traded ?? 0 }];
}

type RawTake = { publicKey: PublicKey; account: NonNullable<Awaited<ReturnType<ReturnType<typeof registryReader>["account"]["take"]["fetch"]>>> };

function buildTake(publicKey: PublicKey, t: RawTake["account"], vault: BetVaultAccount, market: MarketAccount | null, now: number): Omit<Take, "tradedUsdc"> {
  const creatorSide = variant(t.creatorSide) as "yes" | "no";
  const yes = num(vault.yesTotal) / 1e6;
  const no = num(vault.noTotal) / 1e6;
  const tradingEnd = num(vault.marketEndTs);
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
    stop: stopFromChain(t.priceSource),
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
    vault,
    market,
    marketState: market ? marketState(market, now) : null,
    // "Back" is always the creator's side, whichever of YES/NO that is.
    backTotal: creatorSide === "yes" ? yes : no,
    fadeTotal: creatorSide === "yes" ? no : yes,
    status: variant(t.status),
    phase: phaseOf(variant(t.status), vault, num(t.commitEndTs), tradingEnd, num(t.deadlineTs), now),
  };
}

/** pm-AMM side for an action on a take. Back = the creator's side. */
/** Open for bets: a pre-market order before launch, a share purchase while live. */
export const takingBets = (t: Take) => t.phase === "challenge" || (t.phase === "live" && !!t.market);

export const sideFor = (take: Take, action: "back" | "fade"): "yes" | "no" =>
  action === "back" ? take.creatorSide : take.creatorSide === "yes" ? "no" : "yes";

/** Probability the creator is right, from stakes before launch and the AMM after. */
export function backOdds(take: Take): number | null {
  const yesP = take.marketState
    ? take.marketState.price
    : take.backTotal + take.fadeTotal > 0
      ? (take.creatorSide === "yes" ? take.backTotal : take.fadeTotal) / (take.backTotal + take.fadeTotal)
      : null;
  if (yesP === null) return null;
  return take.creatorSide === "yes" ? yesP : 1 - yesP;
}

/** Re-derive the phase for the current second, between chain refreshes. */
export const atTime = (t: Take, now: number): Take => {
  const phase = phaseOf(t.status, t.vault, t.commitEndTs, t.tradingEndTs, t.deadlineTs, now);
  return phase === t.phase ? t : { ...t, phase };
};

/** The market as a question, e.g. "Will SOL be above $67 on Dec 4, 8:15 PM IST?" */
export const questionOf = (t: Take, usd: (p: Price) => string, when: (ts: number) => string) => questionText(t, usd, when);

/** What the creator claimed, in plain words. */
export const creatorClaim = (t: Take) => (t.creatorSide === "yes" ? "says Yes" : "says No");

/** A fast market resolves within a day of being listed: hours, not weeks. */
export const FAST_SECS = 26 * 3600;
export const isFast = (t: Pick<Take, "createdAt" | "deadlineTs">) => t.deadlineTs - t.createdAt <= FAST_SECS;
