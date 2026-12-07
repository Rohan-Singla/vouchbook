import { createHash } from "node:crypto";
import { pg } from "@backtake/db";
import { clientIp } from "../lib/http";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { DEFAULT_RPC } from "@backtake/shared";

// The pm-AMM faucet gives burners mUSDC but its SOL reserve runs dry, and a wallet with no SOL
// cannot pay fees. This tops a burner up with a little devnet SOL from our sponsor key.
const TOP_UP = 0.02 * LAMPORTS_PER_SOL;
const ONLY_BELOW = 0.005 * LAMPORTS_PER_SOL;
const PER_WALLET_SECS = 3600;
const PER_IP_PER_HOUR = 5;


function sponsor(): Keypair | null {
  const raw = process.env.SPONSOR_SECRET;
  return raw ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw))) : null;
}

export async function POST(req: Request) {
  const kp = sponsor();
  if (!kp) return Response.json({ error: "sponsor not configured" }, { status: 503 });

  let wallet: PublicKey;
  try {
    wallet = new PublicKey(((await req.json()) as { wallet?: string }).wallet ?? "");
  } catch {
    return Response.json({ error: "bad wallet" }, { status: 400 });
  }

  // Claim the grant before sending, in one locked transaction, so parallel requests cannot all
  // pass the limits. The IP is stored hashed.
  const ipHash = createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 32);
  const grant = await pg().begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('faucet'))`;
    const [{ n }] = await tx`SELECT count(*)::int AS n FROM faucet_grants WHERE ip_hash = ${ipHash} AND granted_at > now() - interval '1 hour'`;
    if (n >= PER_IP_PER_HOUR) return "ip" as const;
    const [recent] = await tx`SELECT 1 FROM faucet_grants WHERE wallet = ${wallet.toBase58()} AND granted_at > now() - make_interval(secs => ${PER_WALLET_SECS})`;
    if (recent) return "wallet" as const;
    const [row] = await tx`INSERT INTO faucet_grants (wallet, ip_hash, lamports) VALUES (${wallet.toBase58()}, ${ipHash}, ${TOP_UP}) RETURNING id`;
    return Number(row.id);
  });
  if (grant === "ip") return Response.json({ error: "too many top-ups from this network" }, { status: 429 });
  if (grant === "wallet") return Response.json({ error: "this wallet was topped up recently" }, { status: 429 });
  const release = () => pg()`DELETE FROM faucet_grants WHERE id = ${grant}`.catch(() => {});

  // Confirm over the public websocket: Alchemy's free-tier websocket never delivers confirmations.
  const conn = new Connection(process.env.RPC_URL ?? DEFAULT_RPC, {
    commitment: "confirmed",
    wsEndpoint: process.env.WS_URL ?? "wss://api.devnet.solana.com",
  });
  try {
    if ((await conn.getBalance(wallet)) >= ONLY_BELOW) {
      // Nothing to send: give the grant back, so a wallet that already has SOL does not use up the
      // network's hourly top-ups.
      await release();
      return Response.json({ ok: true, sol: 0 });
    }
  } catch (e) {
    // Nothing was sent, so the wallet may retry straight away.
    await release();
    return Response.json({ error: `balance check failed: ${(e as Error).message.split("\n")[0]}` }, { status: 502 });
  }
  try {
    const sig = await sendAndConfirmTransaction(
      conn,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: wallet, lamports: TOP_UP })),
      [kp],
    );
    return Response.json({ ok: true, sol: TOP_UP / LAMPORTS_PER_SOL, signature: sig });
  } catch (e) {
    // A confirmation timeout does not mean the transfer failed. Release the limit only when the
    // balance read proves it did not land; if that read fails too, keep the limit (no double send).
    const after = await conn.getBalance(wallet).catch(() => null);
    if (after === null || after >= ONLY_BELOW) {
      return Response.json({ ok: after !== null, sol: after !== null ? TOP_UP / LAMPORTS_PER_SOL : 0, error: after === null ? "top-up status unknown, try again later" : undefined }, { status: after === null ? 502 : 200 });
    }
    await release();
    return Response.json({ error: `top-up failed: ${(e as Error).message.split("\n")[0]}` }, { status: 502 });
  }
}
