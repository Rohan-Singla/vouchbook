import type { BN } from "@anchor-lang/core";
import { canonicalToken } from "./palette";
import { PublicKey } from "@solana/web3.js";
import type { BetVaultAccount, MarketAccount } from "@pm-amm/sdk";
import { comparatorFromChain, kindOf, questionText, sourceFromChain, type Comparator, type MarketKind, type Price, type PriceSource } from "@backtake/shared";
import { ammReader, registryReader } from "./chain";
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

/**
 * All takes with their vault and market, in 4 RPC calls. Takes sit at sequential PDAs and the
 * config holds the count, so this needs no getProgramAccounts (which free RPC tiers block).
 */
export async function fetchTakes(): Promise<Take[]> {
  const reg = registryReader();
  const [configPda] = PublicKey.findProgramAddressSync([new TextEncoder().encode("config")], reg.programId);
  const count = (await reg.account.config.fetch(configPda)).takeCount.toNumber();
  const pdas = Array.from({ length: count }, (_, i) => takeAddress(reg.programId, i));
  const accounts = pdas.length ? await reg.account.take.fetchMultiple(pdas) : [];
  return hydrate(
    accounts.flatMap((account, i) => (account ? [{ publicKey: pdas[i], account }] : [])),
  );
}

/** One take by id, or null. Used server-side for share images. */
export async function fetchTake(id: number): Promise<Take | null> {
  const reg = registryReader();
  const pda = takeAddress(reg.programId, id);
  const account = await reg.account.take.fetchNullable(pda);
  return account ? ((await hydrate([{ publicKey: pda, account }]))[0] ?? null) : null;
}

type RawTake = { publicKey: PublicKey; account: NonNullable<Awaited<ReturnType<ReturnType<typeof registryReader>["account"]["take"]["fetch"]>>> };

async function hydrate(raw: RawTake[]): Promise<Take[]> {
  const amm = ammReader();
  if (raw.length === 0) return [];

  const vaults = (await amm.program.account.betVault.fetchMultiple(raw.map((r) => r.account.betVault))) as (BetVaultAccount | null)[];
  const marketKeys = vaults.map((v) => (v?.launched ? v.market : null));
  const launched = marketKeys.filter((k): k is PublicKey => k !== null);
  const markets = launched.length ? ((await amm.program.account.market.fetchMultiple(launched)) as (MarketAccount | null)[]) : [];
  const marketBy = new Map(launched.map((k, i) => [k.toBase58(), markets[i]]));

  const now = Math.floor(Date.now() / 1000);
  const takes: Take[] = [];
  raw.forEach(({ publicKey, account: t }, i) => {
    const vault = vaults[i];
    if (!vault) return;
    const market = vault.launched ? (marketBy.get(vault.market.toBase58()) ?? null) : null;
    const creatorSide = variant(t.creatorSide) as "yes" | "no";
    const yes = num(vault.yesTotal) / 1e6;
    const no = num(vault.noTotal) / 1e6;
    const tradingEnd = num(vault.marketEndTs);
    const { comparator, upper } = comparatorFromChain(t.comparator);
    const priceSource = sourceFromChain(t.priceSource);
    takes.push({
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
      vault,
      market,
      marketState: market ? marketState(market, now) : null,
      // "Back" is always the creator's side, whichever of YES/NO that is.
      backTotal: creatorSide === "yes" ? yes : no,
      fadeTotal: creatorSide === "yes" ? no : yes,
      status: variant(t.status),
      phase: phaseOf(variant(t.status), vault, num(t.commitEndTs), tradingEnd, num(t.deadlineTs), now),
    });
  });
  return takes.sort((a, b) => b.createdAt - a.createdAt);
}

/** pm-AMM side for an action on a take. Back = the creator's side. */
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
