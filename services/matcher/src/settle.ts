/**
 * Settles matches on chain, one transaction per match, in the order they were made. An order's
 * signature rides along only on its first fill; after that its fill account on chain identifies it.
 */
import { BN } from "@anchor-lang/core";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ComputeBudgetProgram, Keypair, PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY, Transaction } from "@solana/web3.js";
import { connection, ed25519Ix, exchangeProgram, orderProof } from "@backtake/chain";
import { exchangePdas as P, orderArg, type Order } from "@backtake/shared";

const KEYS_DIR = process.env.KEYS_DIR ?? resolve(import.meta.dirname, "../../../keys");
export const loadKeypair = (name: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(resolve(KEYS_DIR, `${name}.json`), "utf8"))));

/** The exchange operator: settles matches and opens markets. The curator key on devnet. */
export const operator = loadKeypair(process.env.OPERATOR_KEY ?? "curator");
export const ex = exchangeProgram(operator);

export interface SettleOrder extends Order {
  /** Raw 64-byte signature. */
  sig: Uint8Array;
}

/** How much of an order the chain has filled, or null if it has never been filled (nor cancelled). */
export async function chainFilled(owner: string, nonce: string): Promise<number | null> {
  const f = await ex.account.orderFill.fetchNullable(P.fill(new PublicKey(owner), nonce));
  return f ? Number(f.filled.toString()) : null;
}

export async function settleOne(market: PublicKey, taker: SettleOrder, maker: SettleOrder, size: number, takerPriceBps: number): Promise<string> {
  const [tf, mf] = await connection().getMultipleAccountsInfo([P.fill(new PublicKey(taker.owner), taker.nonce), P.fill(new PublicKey(maker.owner), maker.nonce)]);
  const proofs = [...(tf ? [] : [orderProof(taker, market.toBase58(), taker.sig)]), ...(mf ? [] : [orderProof(maker, market.toBase58(), maker.sig)])];
  const ix = await ex.methods
    .settleMatch(orderArg(taker, BN) as never, orderArg(maker, BN) as never, new BN(size), takerPriceBps)
    .accountsPartial({
      config: P.config(),
      market,
      operator: operator.publicKey,
      takerTrader: P.trader(new PublicKey(taker.owner)),
      makerTrader: P.trader(new PublicKey(maker.owner)),
      takerPosition: P.position(market, new PublicKey(taker.owner)),
      makerPosition: P.position(market, new PublicKey(maker.owner)),
      takerFill: P.fill(new PublicKey(taker.owner), taker.nonce),
      makerFill: P.fill(new PublicKey(maker.owner), maker.nonce),
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    })
    .instruction();
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }));
  if (proofs.length) tx.add(ed25519Ix(proofs));
  tx.add(ix);
  return ex.provider.sendAndConfirm!(tx, [operator]);
}

export async function openLive(market: PublicKey) {
  return ex.methods.openLive().accountsPartial({ market, operator: operator.publicKey }).rpc();
}

/** The program error name in a failed transaction, if there is one. */
export function errorName(e: unknown): string {
  const anyE = e as { error?: { errorCode?: { code?: string } }; logs?: string[]; message?: string };
  const code = anyE.error?.errorCode?.code;
  if (code) return code;
  const log = (anyE.logs ?? []).find((l) => l.includes("Error Code:"));
  return log?.match(/Error Code: (\w+)/)?.[1] ?? String(anyE.message ?? e).slice(0, 200);
}
