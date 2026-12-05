import { AnchorProvider, BN, Program, type IdlAccounts } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { DEFAULT_RPC, TAKE_REGISTRY_PROGRAM_ID, VOUCH_EXCHANGE_PROGRAM_ID, takeRegistryIdl, type TakeRegistry } from "@backtake/shared";
import { exchangeReader, type ExchangeMarket } from "./exchange";

export type TakeAccount = IdlAccounts<TakeRegistry>["take"];

let conn: Connection | null = null;
/** Read-only RPC for the backend services. `RPC_URL` should be a paid endpoint; public devnet rate limits hard. */
// Confirmations go over the public devnet websocket: Alchemy's free tier does not deliver them.
export const connection = () =>
  (conn ??= new Connection(process.env.RPC_URL ?? DEFAULT_RPC, { commitment: "confirmed", wsEndpoint: process.env.WS_URL ?? "wss://api.devnet.solana.com" }));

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

export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("config")], TAKE_REGISTRY_PROGRAM_ID)[0];
export const takePda = (id: number) => {
  const seed = Buffer.alloc(8);
  seed.writeBigUInt64LE(BigInt(id));
  return PublicKey.findProgramAddressSync([Buffer.from("take"), seed], TAKE_REGISTRY_PROGRAM_ID)[0];
};

/** Anchor decodes Rust enums as `{ variantName: {} }`. */
export const variant = (e: object) => Object.keys(e)[0];

/** A take with its order-book exchange market, as read at `slot`. */
export interface ChainTake {
  id: number;
  pda: PublicKey;
  take: TakeAccount;
  exchange: ExchangeMarket | null;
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
 * Exchange takes by id (all of them when `ids` is omitted) with their market, in two batched reads.
 * Takes sit at sequential PDAs and the config holds the count, so no getProgramAccounts, which
 * hosted RPC tiers refuse. The slot is the oldest of the three reads, so a row stamped with it
 * never claims to be newer than its oldest part.
 */
export async function fetchTakes(ids?: number[]): Promise<ChainTake[]> {
  const list = ids ?? Array.from({ length: await takeCount() }, (_, i) => i);
  if (list.length === 0) return [];
  const regCoder = registryReader().coder.accounts;

  const pdas = list.map(takePda);
  const takeRaw = await readMany(pdas);
  const found = takeRaw.flatMap((r, i) => (r.data ? [{ id: list[i], pda: pdas[i], take: regCoder.decode("take", r.data) as TakeAccount, slot: r.slot }] : []));
  if (found.length === 0) return [];

  // Only takes on the order-book exchange; pm-AMM takes belong to branch master.
  const marketRaw = await readMany(found.map((f) => f.take.betVault));
  const exCoder = exchangeReader().coder.accounts;
  return found.flatMap((f, i) => {
    const r = marketRaw[i];
    if (!r.owner?.equals(VOUCH_EXCHANGE_PROGRAM_ID) || !r.data) return [];
    return [{ id: f.id, pda: f.pda, take: f.take, exchange: exCoder.decode("market", r.data) as ExchangeMarket, slot: Math.min(f.slot, r.slot) }];
  });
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
export * from "./exchange";
