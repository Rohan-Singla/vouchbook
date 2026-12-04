import { NextResponse, type NextRequest } from "next/server";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { DEFAULT_RPC } from "@backtake/shared";

// The pm-AMM faucet gives burners mUSDC but its SOL reserve runs dry, and a wallet with no SOL
// cannot pay fees. This tops a burner up with a little devnet SOL from our sponsor key.
const TOP_UP = 0.02 * LAMPORTS_PER_SOL;
const ONLY_BELOW = 0.005 * LAMPORTS_PER_SOL;
const PER_WALLET_SECS = 3600;
const PER_IP_PER_HOUR = 5;

const lastByWallet = new Map<string, number>();
const hitsByIp = new Map<string, number[]>();

function sponsor(): Keypair | null {
  const raw = process.env.SPONSOR_SECRET;
  return raw ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw))) : null;
}

export async function POST(req: NextRequest) {
  const kp = sponsor();
  if (!kp) return NextResponse.json({ error: "sponsor not configured" }, { status: 503 });

  let wallet: PublicKey;
  try {
    wallet = new PublicKey(((await req.json()) as { wallet?: string }).wallet ?? "");
  } catch {
    return NextResponse.json({ error: "bad wallet" }, { status: 400 });
  }

  const now = Date.now() / 1000;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const hits = (hitsByIp.get(ip) ?? []).filter((t) => now - t < 3600);
  if (hits.length >= PER_IP_PER_HOUR) return NextResponse.json({ error: "too many top-ups from this network" }, { status: 429 });
  if (now - (lastByWallet.get(wallet.toBase58()) ?? 0) < PER_WALLET_SECS) {
    return NextResponse.json({ error: "this wallet was topped up recently" }, { status: 429 });
  }

  // Confirm over the public websocket: Alchemy's free-tier websocket never delivers confirmations.
  // Claim the limits before any await, so parallel requests cannot all pass the checks above.
  lastByWallet.set(wallet.toBase58(), now);
  hitsByIp.set(ip, [...hits, now]);

  const conn = new Connection(process.env.NEXT_PUBLIC_RPC_URL ?? DEFAULT_RPC, {
    commitment: "confirmed",
    wsEndpoint: process.env.NEXT_PUBLIC_WS_URL ?? "wss://api.devnet.solana.com",
  });
  if ((await conn.getBalance(wallet)) >= ONLY_BELOW) return NextResponse.json({ ok: true, sol: 0 });
  try {
    const sig = await sendAndConfirmTransaction(
      conn,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: wallet, lamports: TOP_UP })),
      [kp],
    );
    return NextResponse.json({ ok: true, sol: TOP_UP / LAMPORTS_PER_SOL, signature: sig });
  } catch (e) {
    // A confirmation timeout does not mean the transfer failed. Keep the per-wallet limit if it landed.
    if ((await conn.getBalance(wallet).catch(() => 0)) >= ONLY_BELOW) return NextResponse.json({ ok: true, sol: TOP_UP / LAMPORTS_PER_SOL });
    lastByWallet.delete(wallet.toBase58());
    return NextResponse.json({ error: `top-up failed: ${(e as Error).message.split("\n")[0]}` }, { status: 502 });
  }
}
