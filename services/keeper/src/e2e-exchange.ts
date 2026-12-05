// On-chain end-to-end test of vouch_exchange on devnet: opens a take, then runs every match kind, resolution and redeem against it. Run: bun src/e2e-exchange.ts
import { BN } from "@anchor-lang/core";
import { ComputeBudgetProgram, PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY, Transaction, type Keypair } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { USDC_MINT, exchangePdas as P, newNonce, orderArg, type Order } from "@backtake/shared";
import { connection, curator, loadKeypair, registry } from "./env";
import { ed25519Ix, exchange, signOrder } from "./exchange";
import { configPda as regConfigPda, takePda } from "./registry";

const trader = loadKeypair("trader");
const fader = loadKeypair("fader");
const creator = loadKeypair("creator");
const ex = exchange(curator);
const U = 1_000_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const bal = async (kp: Keypair) => (await ex.account.trader.fetchNullable(P.trader(kp.publicKey)))?.balance.toNumber() ?? 0;
const pos = async (m: PublicKey, kp: Keypair) => {
  const p = await ex.account.position.fetchNullable(P.position(m, kp.publicKey));
  return p ? { yes: p.yes.toNumber() / U, no: p.no.toNumber() / U, ay: p.auctionYes.toNumber() / U, an: p.auctionNo.toNumber() / U } : null;
};
function check(cond: boolean, what: string) {
  console.log(`${cond ? "PASS" : "FAIL"} ${what}`);
  if (!cond) process.exitCode = 1;
}

async function deposit(kp: Keypair, amount: number) {
  await exchange(kp)
    .methods.deposit(new BN(amount))
    .accountsPartial({ config: P.config(), source: getAssociatedTokenAddressSync(USDC_MINT, kp.publicKey), vault: (await ex.account.config.fetch(P.config())).vault, owner: kp.publicKey })
    .rpc();
}

const order = (kp: Keypair, side: Order["side"], outcome: Order["outcome"], priceBps: number, shares: number): Order => ({
  owner: kp.publicKey.toBase58(),
  side,
  outcome,
  priceBps,
  size: shares * U,
  nonce: newNonce(),
  expiry: now() + 3600,
});

/** Settle one match; `sign` lists which of the two orders need their signature in this tx. */
async function settle(market: PublicKey, t: [Keypair, Order], m: [Keypair, Order], fill: number, priceBps: number, sign = [true, true]) {
  const entries = [];
  if (sign[0]) entries.push(signOrder(t[0], t[1], market));
  if (sign[1]) entries.push(signOrder(m[0], m[1], market));
  const settleIx = await ex.methods
    .settleMatch(orderArg(t[1], BN) as never, orderArg(m[1], BN) as never, new BN(fill), priceBps)
    .accountsPartial({
      config: P.config(),
      market,
      operator: curator.publicKey,
      takerTrader: P.trader(t[0].publicKey),
      makerTrader: P.trader(m[0].publicKey),
      takerPosition: P.position(market, t[0].publicKey),
      makerPosition: P.position(market, m[0].publicKey),
      takerFill: P.fill(t[0].publicKey, t[1].nonce),
      makerFill: P.fill(m[0].publicKey, m[1].nonce),
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    })
    .instruction();
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
  if (entries.length) tx.add(ed25519Ix(entries));
  tx.add(settleIx);
  const sig = await ex.provider.sendAndConfirm!(tx, [curator]);
  const info = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  console.log(`   settled ${fill / U} @ ${priceBps} (${tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length} bytes, ${info?.meta?.computeUnitsConsumed} CU)`);
  return sig;
}

async function expectFail(what: string, f: () => Promise<unknown>, code: string) {
  try {
    await f();
    check(false, `${what} should fail`);
  } catch (e) {
    const msg = String((e as Error).message) + JSON.stringify((e as { logs?: string[] }).logs ?? []);
    check(msg.includes(code), `${what} rejected (${code})`);
  }
}

// ---- setup ----
const before = { t: await bal(trader), f: await bal(fader), c: await bal(creator) };
await Promise.all([deposit(trader, 20 * U), deposit(fader, 20 * U), deposit(creator, 20 * U)]);
check((await bal(trader)) === before.t + 20 * U, "deposit credits the exchange balance");

const reg = registry(curator);
const takeId = (await reg.account.config.fetch(regConfigPda())).takeCount.toNumber();
const market = P.market(takeId);
const t0 = now();
const auctionEnd = t0 + 30;
const tradingEnd = t0 + 75;
const deadline = t0 + 90;
await ex.methods.createMarket(new BN(takeId), new BN(auctionEnd), new BN(tradingEnd)).accountsPartial({ operator: curator.publicKey }).rpc();
await reg.methods
  .registerTake({
    creatorHandle: "e2e_test",
    postUrl: "https://x.com/e2e_test/status/1",
    creatorWallet: creator.publicKey,
    creatorSide: { yes: {} },
    assetSymbol: "SOL",
    network: "solana",
    pool: "e2e",
    comparator: { above: {} },
    threshold: { mantissa: new BN(50), expo: 0 },
    observationWindowSecs: 60,
    priceSource: { coinGeckoOnchainOhlcv: {} } as never,
    commitEndTs: new BN(auctionEnd),
    deadlineTs: new BN(deadline),
    termsHash: Array(32).fill(0),
    quote: "exchange end-to-end test",
  })
  .accounts({ betVault: market })
  .rpc();
console.log(`take #${takeId} registered on market ${market}`);

// ---- auction ----
const aYes = order(trader, "buy", "yes", 6000, 10);
const aNo = order(fader, "buy", "no", 4500, 10);
await expectFail("settling before the pre-market ends", () => settle(market, [trader, aYes], [fader, aNo], 10 * U, 5800), "WrongPhase");
while (now() < auctionEnd + 2) await sleep(1000);
await expectFail("a clearing price outside a limit", () => settle(market, [trader, aYes], [fader, aNo], 10 * U, 5400), "PriceOutsideLimit");
await settle(market, [trader, aYes], [fader, aNo], 10 * U, 5800);
let m = await ex.account.market.fetch(market);
check(m.pairs.toNumber() === 10 * U && m.auctionYes.toNumber() === 10 * U && m.auctionNo.toNumber() === 10 * U, "auction minted 10 pairs");
check((await bal(trader)) === before.t + 20 * U - 5.8 * U && (await bal(fader)) === before.f + 20 * U - 4.2 * U, "auction: yes paid 5.80, no paid 4.20, no fee");
await ex.methods.openLive().accountsPartial({ market, operator: curator.publicKey }).rpc();

// ---- live: normal, partial fill of a resting maker order ----
const sellYes = order(trader, "sell", "yes", 6000, 6);
const buy1 = order(creator, "buy", "yes", 7000, 4);
await settle(market, [creator, buy1], [trader, sellYes], 4 * U, 6000);
const cAfter1 = await bal(creator);
check(cAfter1 === before.c + 20 * U - 2.4 * U - 0.048 * U, "taker paid 2.40 plus 2% fee (0.048)");
const buy2 = order(creator, "buy", "yes", 6500, 2);
await settle(market, [creator, buy2], [trader, sellYes], 2 * U, 6000, [true, false]);
check(true, "second fill of the resting sell needed no new signature");
await expectFail("filling past an order's size", () => settle(market, [creator, order(creator, "buy", "yes", 6500, 1)], [trader, sellYes], 1 * U, 6000, [true, false]), "Overfill");
await expectFail("a tampered order (size changed after signing)", () => settle(market, [creator, order(creator, "buy", "yes", 6500, 1)], [trader, { ...sellYes, size: 9 * U }], 1 * U, 6000, [true, false]), "NonceReused");
await expectFail("an unsigned order", () => settle(market, [creator, order(creator, "buy", "yes", 6500, 1)], [fader, order(fader, "sell", "no", 3000, 1)], 1 * U, 6500, [true, false]), "MissingSignature");

// ---- live: merge ----
const mYes = order(trader, "sell", "yes", 6500, 2);
const mNo = order(fader, "sell", "no", 3000, 2);
await settle(market, [trader, mYes], [fader, mNo], 2 * U, 6800);
m = await ex.account.market.fetch(market);
check(m.pairs.toNumber() === 8 * U, "merge destroyed 2 pairs");
console.log("positions", { trader: await pos(market, trader), fader: await pos(market, fader), creator: await pos(market, creator) });
console.log(`fee pot ${m.feePot.toNumber() / U}, volume ${m.volume.toNumber() / U}`);

// ---- cancel ----
const cancelled = order(fader, "buy", "no", 3000, 1);
await exchange(fader).methods.cancelOrder(new BN(cancelled.nonce)).accountsPartial({ owner: fader.publicKey }).rpc();
await expectFail("a cancelled order", () => settle(market, [creator, order(creator, "buy", "yes", 7000, 1)], [fader, cancelled], 1 * U, 7000), "OrderCancelled");

// ---- resolve ----
while (now() < deadline + 2) await sleep(1000);
await expectFail("resolving before the registry has an outcome", () => ex.methods.resolveMarket().accountsPartial({ config: P.config(), market, take: takePda(takeId) }).rpc(), "NotSettledYet");
await reg.methods
  .recordResolution({ observed: { mantissa: new BN(5512), expo: -2 }, observedAt: new BN(deadline), evidenceHash: Array(32).fill(1), evidenceUri: "https://example.com/e2e" })
  .accounts({ config: regConfigPda(), take: takePda(takeId), resolver: curator.publicKey })
  .rpc();
await ex.methods.resolveMarket().accountsPartial({ config: P.config(), market, take: takePda(takeId) }).rpc();
m = await ex.account.market.fetch(market);
const pot = m.creatorCut.toNumber() + m.winnersCut.toNumber();
check(Object.keys(m.phase)[0] === "resolved" && Object.keys(m.outcome!)[0] === "yes", "market resolved YES from the registry");
check(m.creatorCut.toNumber() === Math.floor(pot / 2), `creator (right) gets half the pot: ${m.creatorCut.toNumber() / U}`);

const pre = { t: await bal(trader), f: await bal(fader), c: await bal(creator) };
for (const kp of [trader, fader, creator]) {
  await exchange(kp).methods.redeem().accountsPartial({ market, owner: kp.publicKey }).rpc();
}
await exchange(creator).methods.claimCreatorFee().accountsPartial({ market, creator: creator.publicKey }).rpc();
const post = { t: await bal(trader), f: await bal(fader), c: await bal(creator) };
console.log("redeemed (mUSDC)", { trader: (post.t - pre.t) / U, fader: (post.f - pre.f) / U, creator: (post.c - pre.c) / U });
// trader: 10 yes - 6 sold - 2 merged = 2 yes -> 2.00, plus all of the winners' cut (only YES auction holder)
check(post.t - pre.t === 2 * U + m.winnersCut.toNumber(), "trader: 2 winning shares plus the whole winners' cut");
check(post.f === pre.f, "fader (NO) gets nothing");
check(post.c - pre.c === 6 * U + m.creatorCut.toNumber(), "creator: 6 winning shares plus the creator cut");
await expectFail("redeeming twice pays nothing more", async () => {
  await exchange(trader).methods.redeem().accountsPartial({ market, owner: trader.publicKey }).rpc();
  if ((await bal(trader)) !== post.t) throw new Error("paid twice");
  throw new Error("ok-no-double");
}, "ok-no-double");

// ---- withdraw everything this test added ----
for (const kp of [trader, fader, creator]) {
  const b = await bal(kp);
  await exchange(kp).methods.withdraw(new BN(b)).accountsPartial({ config: P.config(), destination: getAssociatedTokenAddressSync(USDC_MINT, kp.publicKey), vault: (await ex.account.config.fetch(P.config())).vault, owner: kp.publicKey }).rpc();
  check((await bal(kp)) === 0, `withdrew ${b / U} for ${kp.publicKey.toBase58().slice(0, 4)}`);
}
const vault = await connection.getTokenAccountBalance((await ex.account.config.fetch(P.config())).vault);
const cfg = await ex.account.config.fetch(P.config());
// Other wallets (the house market maker) keep deposits here too; every market so far is redeemed.
const house = await ex.account.trader.fetchNullable(P.trader(loadKeypair("house").publicKey));
const deposits = house ? house.balance.toNumber() : 0;
console.log(`vault left ${vault.value.uiAmount}: platform fees ${cfg.platformFees.toNumber() / U}, other deposits ${deposits / U}`);
check(Number(vault.value.amount) === cfg.platformFees.toNumber() + deposits, "vault holds exactly the platform fees plus open deposits (everything else paid out)");
