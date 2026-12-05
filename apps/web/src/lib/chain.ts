import { AnchorProvider, Program } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { DEFAULT_RPC, PM_AMM_PROGRAM_ID, USDC_MINT, takeRegistryIdl, type TakeRegistry } from "@backtake/shared";

/**
 * Solana JSON-RPC goes through the API's /rpc proxy, which holds the provider key. In the browser
 * that is same-origin; on the server (OG images, server components) it is the API directly.
 */
export const RPC_URL =
  typeof window !== "undefined" ? `${window.location.origin}/rpc` : `${process.env.API_URL ?? "http://localhost:4000"}/rpc`;

let conn: Connection | null = null;
// Confirmations use the public devnet websocket: Alchemy's free tier does not deliver them.
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "wss://api.devnet.solana.com";
export const connection = () => (conn ??= new Connection(RPC_URL, { commitment: "confirmed", wsEndpoint: WS_URL }));

/** Public devnet RPC, used only for getProgramAccounts scans that free RPC tiers refuse. */
let scanConn: Connection | null = null;
export const scanConnection = () => (scanConn ??= new Connection(DEFAULT_RPC, "confirmed"));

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
export function registryReader() {
  return (reg ??= new Program<TakeRegistry>(
    takeRegistryIdl as TakeRegistry,
    new AnchorProvider(connection(), readOnlyWallet as never, { commitment: "confirmed" }),
  ));
}

export function registryFor(provider: AnchorProvider) {
  return new Program<TakeRegistry>(takeRegistryIdl as TakeRegistry, provider);
}

let amm: PmAmmClient | null = null;
export const ammReader = () => (amm ??= PmAmmClient.readOnly(connection(), PM_AMM_PROGRAM_ID, USDC_MINT));

export const explorer = (kind: "tx" | "address", id: string | PublicKey) =>
  `https://solscan.io/${kind === "tx" ? "tx" : "account"}/${id.toString()}?cluster=devnet`;
