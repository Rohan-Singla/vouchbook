import { AnchorProvider } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { RPC_URL } from "./chain";
import { quoteSwap, minOutput } from "./pm-amm/pm-amm-helpers";
import { DEVNET } from "./pm-amm/devnet";
import { apiBase, fetchTake, sideFor, takingBets, type Take } from "./takes";
import type { PublicModeration } from "./use-moderation";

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
 * The market for a blink and why it cannot take bets, if so: an admin cancelling it or hiding it
 * counts, as on the market page. Throws when the API cannot be reached, so that is not reported as
 * a missing market.
 */
export async function blinkMarket(id: number, headers: Record<string, string>): Promise<{ take: Take | null; closed: string | null }> {
  // Moderation that cannot be read counts as none, as on the market page: one failing endpoint
  // must not take every blink down.
  const [take, mod] = await Promise.all([
    fetchTake(id, headers),
    fetch(`${apiBase()}/api/moderation`, { headers, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<PublicModeration>) : null))
      .catch(() => null),
  ]);
  if (!take) return { take: null, closed: null };
  const closed = mod?.cancelling.includes(id)
    ? "Vouchbook is cancelling this market; every order is refunded."
    : mod?.hidden.some((h) => h.takeId === id)
      ? "This market was removed from listings."
      : !takingBets(take)
        ? take.resolution
          ? "This market is settled."
          : "This market is not taking bets right now."
        : null;
  return { take, closed };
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
  const raw = Math.round(usdc * 1e6);
  // The slip refuses a bet the wallet cannot pay for; a blink says so too, instead of handing over a
  // transaction that fails in the wallet with a token-program error.
  // No token account at all means no mUSDC; any other failure is a read error, not a zero balance.
  const ata = getAssociatedTokenAddressSync(DEVNET.usdcMint, account, true);
  const info = await connection.getAccountInfo(ata).catch(() => undefined);
  if (info === undefined) throw new Error("could not read this wallet's balance; try again in a moment");
  const have = info ? Number((await connection.getTokenAccountBalance(ata)).value.amount) : 0;
  if (have < raw) throw new Error(`this wallet has ${have / 1e6} mUSDC; get free devnet mUSDC at vouchbook.space first`);
  const blockhash = connection.getLatestBlockhash("confirmed");
  // Started early to save a round trip; handled here so a failure is never left unobserved.
  blockhash.catch(() => {});
  // The SDK floors amount * 1e6; half a raw unit more lands it on the intended amount.
  if (take.phase === "challenge") await client.send.betCommit(take.betVault, side, (raw + 0.5) / 1e6);
  else {
    const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
    // Quoted from the chain now, not from the API's copy, which can trail a few trades.
    const market = await client.fetchMarket(take.vault.market);
    if (!market) throw new Error("could not read the market");
    await client.send.swap(take.vault.market, dir, raw, minOutput(quoteSwap(market, dir, raw), BLINK_SLIPPAGE_BPS));
  }
  if (!ixs) throw new Error("could not build the transaction");
  const tx = new Transaction({ feePayer: account, recentBlockhash: (await blockhash).blockhash }).add(...(ixs as TransactionInstruction[]));
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}
