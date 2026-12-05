import { AnchorProvider, BN, Program, type IdlAccounts } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PmAmmClient, type BetVaultAccount, type MarketAccount } from "@pm-amm/sdk";
import { capitalPhi, i80f48ToNumber } from "@pm-amm/sdk/math";
import { DEFAULT_RPC, PM_AMM_PROGRAM_ID, TAKE_REGISTRY_PROGRAM_ID, USDC_MINT, takeRegistryIdl, type TakeRegistry } from "@backtake/shared";

export type TakeAccount = IdlAccounts<TakeRegistry>["take"];
export type { BetVaultAccount, MarketAccount };

let conn: Connection | null = null;
/** Read-only RPC for the backend services. `RPC_URL` should be a paid endpoint; public devnet rate limits hard. */
export const connection = () => (conn ??= new Connection(process.env.RPC_URL ?? DEFAULT_RPC, "confirmed"));

/** Anchor needs a wallet even to read; this one can never sign. */
const readOnlyWallet = {
  publicKey: Keypair.generate().publicKey,
  signTransaction: async () => {
    throw new Error("read-only");
  },
  signAllTransactions: async () => {
    throw new Error("read-only");
  },
};

let reg: Program<TakeRegistry> | null = null;
export const registryReader = () =>
  (reg ??= new Program<TakeRegistry>(
    takeRegistryIdl as TakeRegistry,
    new AnchorProvider(connection(), readOnlyWallet as never, { commitment: "confirmed" }),
  ));

let amm: PmAmmClient | null = null;
export const ammReader = () => (amm ??= PmAmmClient.readOnly(connection(), PM_AMM_PROGRAM_ID, USDC_MINT));

export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("config")], TAKE_REGISTRY_PROGRAM_ID)[0];
export const takePda = (id: number) => {
  const seed = Buffer.alloc(8);
  seed.writeBigUInt64LE(BigInt(id));
  return PublicKey.findProgramAddressSync([Buffer.from("take"), seed], TAKE_REGISTRY_PROGRAM_ID)[0];
};

/** Anchor decodes Rust enums as `{ variantName: {} }`. */
export const variant = (e: object) => Object.keys(e)[0];

/** A take with its bet vault and (once launched) its pm-AMM market, as read at `slot`. */
export interface ChainTake {
  id: number;
  pda: PublicKey;
  take: TakeAccount;
  vault: BetVaultAccount | null;
  market: MarketAccount | null;
  slot: number;
}

export async function takeCount(): Promise<number> {
  return (await registryReader().account.config.fetch(configPda())).takeCount.toNumber();
}

/** Raw accounts plus the slot they were read at; getMultipleAccounts caps at 100 keys per call. */
async function readMany(keys: PublicKey[]) {
  const out: { data: Buffer | null; owner: PublicKey | null; slot: number }[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    const { context, value } = await connection().getMultipleAccountsInfoAndContext(keys.slice(i, i + 100));
    for (const info of value) out.push({ data: info?.data ?? null, owner: info?.owner ?? null, slot: context.slot });
  }
  return out;
}

/**
 * Takes by id (all of them when `ids` is omitted) with vault and market, in three batched reads.
 * Takes sit at sequential PDAs and the config holds the count, so no getProgramAccounts, which
 * hosted RPC tiers refuse. The slot is the oldest of the three reads, so a row stamped with it
 * never claims to be newer than its oldest part.
 */
export async function fetchTakes(ids?: number[]): Promise<ChainTake[]> {
  const list = ids ?? Array.from({ length: await takeCount() }, (_, i) => i);
  if (list.length === 0) return [];
  const regCoder = registryReader().coder.accounts;
  const ammCoder = ammReader().program.coder.accounts;

  const pdas = list.map(takePda);
  const takeRaw = await readMany(pdas);
  let found = takeRaw.flatMap((r, i) => (r.data ? [{ id: list[i], pda: pdas[i], take: regCoder.decode("take", r.data) as TakeAccount, slot: r.slot }] : []));
  if (found.length === 0) return [];

  // The registry also accepts markets of the order-book exchange (branch `orderbook`); this
  // version only runs pm-AMM markets, so those takes are left out.
  const allVaultRaw = await readMany(found.map((f) => f.take.betVault));
  const keep = allVaultRaw.map((r) => !r.owner || r.owner.equals(PM_AMM_PROGRAM_ID));
  found = found.filter((_, i) => keep[i]);
  const vaultRaw = allVaultRaw.filter((_, i) => keep[i]);
  if (found.length === 0) return [];
  const vaults = vaultRaw.map((r) => (r.data ? (ammCoder.decode("betVault", r.data) as BetVaultAccount) : null));
  const marketKeys = vaults.map((v) => (v?.launched ? v.market : null));
  const launched = marketKeys.filter((k): k is PublicKey => k !== null);
  const marketRaw = launched.length ? await readMany(launched) : [];
  const marketBy = new Map(launched.map((k, i) => [k.toBase58(), marketRaw[i]]));

  return found.map((f, i) => {
    const m = marketKeys[i] ? marketBy.get(marketKeys[i]!.toBase58()) : undefined;
    const slots = [f.slot, vaultRaw[i].slot, ...(m ? [m.slot] : [])];
    return {
      id: f.id,
      pda: f.pda,
      take: f.take,
      vault: vaults[i],
      market: m?.data ? (ammCoder.decode("market", m.data) as MarketAccount) : null,
      slot: Math.min(...slots),
    };
  });
}

/**
 * YES price of a launched market at `now`, as the program would see it after accrual: reserves are
 * stored as of `lastAccrualTs` and liquidity decays as L0 * sqrt(T - t). Same math as the web app's
 * `marketState`. Pass `now = lastAccrualTs` for the price right after the market's last trade.
 */
export function marketYesPrice(m: MarketAccount, now = Math.floor(Date.now() / 1000)): number {
  if (m.winningSide === 1) return 1;
  if (m.winningSide === 2) return 0;
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  return lEff > 0 ? capitalPhi((y - x) / lEff) : 0.5;
}

/** Pre-market implied YES odds from the order totals, or null with no orders yet. */
export function vaultYesPrice(v: BetVaultAccount): number | null {
  const yes = v.yesTotal.toNumber();
  const no = v.noTotal.toNumber();
  return yes + no > 0 ? yes / (yes + no) : null;
}

/**
 * An Anchor-decoded account as plain JSON: BN as a decimal string, PublicKey as base58, byte
 * arrays as number arrays, enums left as `{ variant: {} }`, field names camelCase as Anchor gives
 * them. Reverse it with `new BN(s)` / `new PublicKey(s)` on the fields the IDL types as
 * u64/i64/u128/i128 and pubkey.
 */
export function toJson(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (BN.isBN(v)) return (v as BN).toString();
  if (v instanceof PublicKey) return v.toBase58();
  if (v instanceof Uint8Array) return Array.from(v);
  if (Array.isArray(v)) return v.map(toJson);
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "object") return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, toJson(x)]));
  return v;
}
