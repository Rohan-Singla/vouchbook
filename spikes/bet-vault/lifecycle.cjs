// Spike: full bet vault lifecycle on devnet, the way Back the Take will use it.
//
//   curator  creates the vault (authority + resolver), launches, resolves, settles
//   creator  backs the take (YES, 30 mUSDC)
//   fader    fades the take (NO, 20 mUSDC)
//   trader   buys YES on the live market after launch (5 mUSDC)
//
// Then YES wins, and everyone claims. Prints mUSDC deltas per wallet.
//
//   node lifecycle.cjs            (wallets are created/reused under ./keys)

const fs = require("fs");
const path = require("path");
const {
  Connection,
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const KEYS = path.join(__dirname, "keys");

const COMMIT_SECS = 60;
// launch_bet_vault requires market_end_ts > now + 300, counted from launch, so leave headroom.
const MARKET_SECS = 420;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function wallet(name) {
  fs.mkdirSync(KEYS, { recursive: true });
  const file = path.join(KEYS, `${name}.json`);
  if (fs.existsSync(file)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
  const kp = Keypair.generate();
  fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

async function usdc(conn, owner) {
  try {
    return Number((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(USDC_MINT, owner))).value.uiAmount);
  } catch {
    return 0;
  }
}

async function fund(conn, name, kp) {
  if ((await usdc(conn, kp.publicKey)) < 60) {
    const res = await fetch(FAUCET, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: kp.publicKey.toBase58() }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`faucet ${res.status} for ${name}: ${body.error}`);
    await conn.confirmTransaction(body.signature, "confirmed");
    log(`funded ${name}: +${body.amount} mUSDC, +${body.sol} SOL`);
  }
  // Public airdrops are rate-limited, so the curator wallet is the SOL treasury for the others.
  if (name !== "curator" && (await conn.getBalance(kp.publicKey)) < 0.02 * LAMPORTS_PER_SOL) {
    const treasury = wallet("curator");
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: kp.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }),
    );
    await sendAndConfirmTransaction(conn, tx, [treasury]);
    log(`topped up ${name} with 0.05 SOL from curator`);
  }
  const sol = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  log(`${name.padEnd(8)} ${kp.publicKey.toBase58()}  ${sol.toFixed(3)} SOL  ${await usdc(conn, kp.publicKey)} mUSDC`);
}

function clientFor(conn, kp) {
  return PmAmmClient.fromProvider(new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" }), PROGRAM_ID, USDC_MINT);
}

function yesPrice(m) {
  const t = now();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(m.endTs.toNumber() - t, 1));
  const lLast = lZero * Math.sqrt(Math.max(m.endTs.toNumber() - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  return { x, y, lEff, price: priceFromReserves(x, y, lEff) };
}

async function waitUntil(ts, label) {
  while (now() < ts) {
    log(`waiting ${ts - now()}s for ${label}`);
    await sleep(Math.min(30, ts - now() + 2) * 1000);
  }
}

async function retry(fn, label, tries = 6) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      log(`${label} failed (${String(e.message).split("\n")[0]}), retry ${i}`);
      await sleep(3000 * i);
    }
  }
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const ws = { curator: wallet("curator"), creator: wallet("creator"), fader: wallet("fader"), trader: wallet("trader") };
  for (const [n, kp] of Object.entries(ws)) await fund(conn, n, kp);
  const start = {};
  for (const [n, kp] of Object.entries(ws)) start[n] = await usdc(conn, kp.publicKey);

  const c = Object.fromEntries(Object.entries(ws).map(([n, kp]) => [n, clientFor(conn, kp)]));

  // 1. Curator opens the take.
  const { betVaultPda } = await c.curator.send.createBetVault({
    name: "SPIKE SOL>$65 @deadline",
    commitDurationSecs: COMMIT_SECS,
    marketDurationSecs: MARKET_SECS,
    minTotal: 10,
    lpBps: 5000,
    resolver: ws.curator.publicKey,
    voidGraceSecs: 300,
  });
  const vault = new PublicKey(betVaultPda);
  let v = await c.curator.fetchBetVault(vault);
  log(`vault ${betVaultPda}  commitEnd=+${v.commitEndTs.toNumber() - now()}s  marketEnd=+${v.marketEndTs.toNumber() - now()}s`);

  // 2. Creator backs, fader fades.
  await retry(() => c.creator.send.betCommit(vault, "yes", 30), "creator commit");
  await retry(() => c.fader.send.betCommit(vault, "no", 20), "fader commit");
  v = await c.curator.fetchBetVault(vault);
  log(`committed yes=${v.yesTotal.toNumber() / 1e6} no=${v.noTotal.toNumber() / 1e6}`);

  // 3. Launch after the challenge window.
  await waitUntil(v.commitEndTs.toNumber() + 1, "commit window to close");
  const { marketPda } = await retry(() => c.curator.send.launchBetVault(vault), "launch");
  const market = new PublicKey(marketPda);
  let m = await c.curator.fetchMarket(market);
  log(`launched market ${marketPda}  YES ${(yesPrice(m).price * 100).toFixed(2)}%  endTs=+${m.endTs.toNumber() - now()}s`);

  // 4. Outside trader buys YES on the live market.
  const s = yesPrice(m);
  const amountIn = 5_000_000;
  const { output } = estimateSwapOutput(s.x, s.y, s.lEff, amountIn * 0.98, "yes");
  await retry(() => c.trader.send.swap(market, "usdcToYes", amountIn, Math.floor(output * 0.95)), "swap");
  m = await c.curator.fetchMarket(market);
  log(`trader bought YES, price now ${(yesPrice(m).price * 100).toFixed(2)}%`);

  // 5. Resolve after the deadline, settle, claim.
  await waitUntil(m.endTs.toNumber() + 2, "market to end");
  await retry(() => c.curator.send.resolveBetVault(vault, "yes"), "resolve");
  log("resolved YES");
  await retry(() => c.curator.send.settleBetVault(vault), "settle");
  log("settled");
  await retry(() => c.creator.send.claimBet(vault), "creator claimBet");
  log("creator claimed");
  try {
    await c.fader.send.claimBet(vault);
    log("fader claimBet went through (expected nothing to claim)");
  } catch (e) {
    log(`fader claimBet rejected as expected: ${String(e.message).split("\n")[0].slice(0, 120)}`);
  }
  await retry(() => c.trader.send.claimWinnings(market), "trader claimWinnings");
  log("trader claimed");

  console.log("\nmUSDC deltas");
  for (const [n, kp] of Object.entries(ws)) {
    const d = (await usdc(conn, kp.publicKey)) - start[n];
    console.log(`  ${n.padEnd(8)} ${d >= 0 ? "+" : ""}${d.toFixed(4)}`);
  }
  console.log(`\nvault  https://solscan.io/account/${betVaultPda}?cluster=devnet`);
  console.log(`market https://solscan.io/account/${marketPda}?cluster=devnet`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
