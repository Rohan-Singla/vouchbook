import { BN } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import type { Program } from "@anchor-lang/core";
import { TAKE_REGISTRY_PROGRAM_ID, type Price, type TakeRegistry } from "@backtake/shared";

export const configPda = () =>
  PublicKey.findProgramAddressSync([Buffer.from("config")], TAKE_REGISTRY_PROGRAM_ID)[0];

export const takePda = (id: number | bigint) => {
  const seed = Buffer.alloc(8);
  seed.writeBigUInt64LE(BigInt(id));
  return PublicKey.findProgramAddressSync([Buffer.from("take"), seed], TAKE_REGISTRY_PROGRAM_ID)[0];
};

export const priceToChain = (p: Price) => ({ mantissa: new BN(p.mantissa.toString()), expo: p.expo });
export const priceFromChain = (p: { mantissa: BN; expo: number }): Price => ({
  mantissa: BigInt(p.mantissa.toString()),
  expo: p.expo,
});

/** Anchor decodes Rust enums as `{ variantName: {} }`. */
export const variant = <T extends object>(e: T) => Object.keys(e)[0];

/** Every take, by sequential PDA. Avoids getProgramAccounts, which free RPC tiers block. */
export async function allTakes(program: Program<TakeRegistry>) {
  const count = (await program.account.config.fetch(configPda())).takeCount.toNumber();
  const pdas = Array.from({ length: count }, (_, i) => takePda(i));
  const accounts = pdas.length ? await program.account.take.fetchMultiple(pdas) : [];
  return accounts.flatMap((account, i) => (account ? [{ publicKey: pdas[i], account }] : []));
}
