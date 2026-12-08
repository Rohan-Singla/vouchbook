/**
 * pm-AMM devnet constants, balances and test funding: the faucet hands out
 * mUSDC (pm-AMM's devnet test dollar) and our /api/fund route tops up fee SOL.
 *
 * Deps: @solana/web3.js @solana/spl-token
 */
import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";

export const DEVNET = {
  rpc: "https://api.devnet.solana.com",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"), // mUSDC, 6 dp
  faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
};

export interface Balances {
  sol: number;
  usdc: number;
}

export async function getBalances(connection: Connection, owner: PublicKey): Promise<Balances> {
  const ata = getAssociatedTokenAddressSync(DEVNET.usdcMint, owner);
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(owner),
    connection
      .getTokenAccountBalance(ata)
      .then((b) => Number(b.value.uiAmount ?? 0))
      .catch(() => 0), // no token account yet
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc };
}

export type FundResult =
  | { funded: true; signature: string; usdc: number; sol: number }
  | { funded: false; reason: string; retryAfterSecs?: number };

/**
 * Ask the faucet for mUSDC (+ devnet SOL for fees) as a "player" wallet.
 * Never throws: a refusal (e.g. 1 claim per wallet per hour) comes back as
 * `{ funded: false, reason }` so the UI can show it.
 */
export async function faucetFund(connection: Connection, owner: PublicKey): Promise<FundResult> {
  try {
    const res = await fetch(DEVNET.faucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }),
    });
    const body = await res.json();
    if (!res.ok) {
      const retry = Number(res.headers.get("Retry-After")) || undefined;
      return { funded: false, reason: body.error ?? `faucet ${res.status}`, retryAfterSecs: retry };
    }
    await connection.confirmTransaction(body.signature, "confirmed");
    return { funded: true, signature: body.signature, usdc: body.amount, sol: body.sol ?? 0 };
  } catch (e) {
    // fetch() only throws on network / CORS failures, with a cryptic message.
    const msg = e instanceof Error ? e.message : String(e);
    return { funded: false, reason: `faucet unreachable (${msg})` };
  }
}

/** Below these, `ensureFunded` asks the faucet for a top-up. */
export const LOW = { sol: 0.003, usdc: 10 };

/** Fund the wallet if it is low on SOL or mUSDC. */
export async function ensureFunded(connection: Connection, owner: PublicKey) {
  const before = await getBalances(connection, owner);
  if (before.sol >= LOW.sol && before.usdc >= LOW.usdc) return { balances: before, fund: null, received: 0 };
  const fund = await faucetFund(connection, owner);
  // Back the Take: the pm-AMM faucet often skips SOL ("solSkipped":"reserve"), so top up fee SOL
  // from our own sponsor route.
  const sponsorError = (await getBalances(connection, owner)).sol < LOW.sol ? await sponsorSol(owner) : null;
  const after = await getBalances(connection, owner);
  if (after.sol < LOW.sol) {
    // A wallet without fee SOL cannot sign anything, whatever the faucet said about mUSDC.
    return { balances: after, fund: { funded: false, reason: `no SOL for fees: ${sponsorError ?? "sponsor top-up did not arrive"}` } as FundResult, received: after.usdc - before.usdc };
  }
  return { balances: after, fund: after.usdc > 0 ? null : fund, received: after.usdc - before.usdc };
}

/** Asks our /api/fund route for fee SOL. Returns the reason on failure, null on success. */
export async function sponsorSol(owner: PublicKey): Promise<string | null> {
  try {
    const res = await fetch("/api/fund", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58() }),
    });
    if (res.ok) return null;
    const body = await res.json().catch(() => ({}));
    return body.error ?? `sponsor ${res.status}`;
  } catch (e) {
    return `sponsor unreachable (${e instanceof Error ? e.message : String(e)})`;
  }
}
