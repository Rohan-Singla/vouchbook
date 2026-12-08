import { AnchorProvider } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { Connection, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { RPC_URL } from "./chain";
import { quoteSwap, minOutput } from "./pm-amm/pm-amm-helpers";
import { DEVNET } from "./pm-amm/devnet";
import { sideFor, takingBets, type Take } from "./takes";

/**
 * Solana Actions (blinks): a market's Back and Fade buttons outside the site, in any blink client.
 * Headers and shapes follow @solana/actions-spec 2.4 and the @solana/actions SDK's constants.
 */
export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "Content-Type": "application/json",
  "X-Action-Version": "2.4",
  // CAIP-2 id of Solana devnet.
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};

export const actionJson = (body: unknown, status = 200) => Response.json(body, { status, headers: ACTION_HEADERS });
export const actionError = (message: string, status = 400) => actionJson({ message }, status);

/** Most a blink can stake in one go; the site's own slip has no such cap. */
export const BLINK_MAX_USDC = 1000;
/**
 * A blink is signed whenever the user gets to it in another app, so a live buy allows 5% slippage
 * (the slip, priced the moment you press, allows 1%).
 */
const BLINK_SLIPPAGE_BPS = 500;


/**
 * Headers that carry the visitor's IP to the API, as the site's proxy does, so each blink user
 * has their own rate limit rather than sharing this server's.
 */
export function visitorHeaders(req: Request): Record<string, string> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const secret = process.env.PROXY_SECRET;
  return ip && secret ? { "x-client-ip": ip, "x-proxy-secret": secret } : {};
}

/**
 * The unsigned transaction for `account` to back or fade `take` with `usdc` mUSDC: a pre-market
 * order before launch, a share purchase once live. Built by the pm-AMM SDK's own send path, with
 * the send swapped for capture, so it carries the same token-account setup as a trade on the site.
 */
export async function blinkTransaction(take: Take, account: PublicKey, action: "back" | "fade", usdc: number, headers: Record<string, string> = {}): Promise<string> {
  const connection = new Connection(RPC_URL, { commitment: "confirmed", httpHeaders: headers });
  const wallet = { publicKey: account, signTransaction: async <T>(t: T) => t, signAllTransactions: async <T>(t: T[]) => t };
  const client = PmAmmClient.fromProvider(new AnchorProvider(connection, wallet as never, { commitment: "confirmed" }), DEVNET.programId, DEVNET.usdcMint);
  let ixs: TransactionInstruction[] | null = null;
  (client as unknown as { sendIxs: (i: TransactionInstruction[]) => Promise<string> }).sendIxs = async (i) => {
    ixs = i;
    return "";
  };
  const side = sideFor(take, action);
  if (!takingBets(take)) throw new Error("this market is not taking bets right now");
  if (take.phase === "challenge") await client.send.betCommit(take.betVault, side, usdc);
  else {
    const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
    const raw = Math.round(usdc * 1e6);
    await client.send.swap(take.vault.market, dir, raw, minOutput(quoteSwap(take.market!, dir, raw), BLINK_SLIPPAGE_BPS));
  }
  if (!ixs) throw new Error("could not build the transaction");
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: account, recentBlockhash: blockhash }).add(...(ixs as TransactionInstruction[]));
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}
