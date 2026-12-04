import { BN } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import { TAKE_REGISTRY_PROGRAM_ID, type Price } from "@backtake/shared";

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
