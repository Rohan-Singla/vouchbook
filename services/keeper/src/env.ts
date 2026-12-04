import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { DEFAULT_RPC, PM_AMM_PROGRAM_ID, USDC_MINT, takeRegistryIdl, type TakeRegistry } from "@backtake/shared";

const KEYS_DIR = process.env.KEYS_DIR ?? resolve(import.meta.dirname, "../../../keys");

export function loadKeypair(name: string): Keypair {
  const raw = readFileSync(resolve(KEYS_DIR, `${name}.json`), "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

// Alchemy's free-tier websocket does not deliver signature confirmations (transactions land, but
// confirmTransaction times out after 30s), so confirmations go over the public devnet websocket.
export const connection = new Connection(process.env.RPC_URL ?? DEFAULT_RPC, {
  commitment: "confirmed",
  wsEndpoint: process.env.WS_URL ?? "wss://api.devnet.solana.com",
});

export function provider(kp: Keypair) {
  return new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" });
}

export function registry(kp: Keypair) {
  return new Program<TakeRegistry>(takeRegistryIdl as TakeRegistry, provider(kp));
}

export function pmAmm(kp: Keypair) {
  return PmAmmClient.fromProvider(provider(kp), PM_AMM_PROGRAM_ID, USDC_MINT);
}

/** One key holds both roles for the hackathon. Split them by setting RESOLVER_KEY. */
export const curator = loadKeypair(process.env.CURATOR_KEY ?? "curator");
export const resolver = loadKeypair(process.env.RESOLVER_KEY ?? "curator");

export async function fetchVault(client: PmAmmClient, pda: PublicKey) {
  const v = await client.fetchBetVault(pda);
  if (!v) throw new Error(`bet vault ${pda} not found`);
  return v;
}
