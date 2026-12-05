// Scripted market against the running order-book stack (matcher on MATCHER_URL). Open a short take first, then run: bun src/e2e-orderbook.ts <takeId>
import { readFileSync } from "node:fs";
import { Keypair, PublicKey } from "@solana/web3.js";
import { exchangePdas } from "@backtake/shared";
import { Trader } from "./client";

const kp = (n: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`../../keys/${n}.json`, "utf8"))));
const [trader, fader, creator] = ["trader", "fader", "creator"].map((n) => new Trader(kp(n)));
const U = 1_000_000;
const takeId = Number(process.argv[2]);
const market = exchangePdas.market(takeId).toBase58();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const check = (c: boolean, what: string) => {
  console.log(`${c ? "PASS" : "FAIL"} ${what}`);
  if (!c) process.exitCode = 1;
};
const expectErr = async (what: string, f: () => Promise<unknown>, text: string) => {
  try {
    await f();
    check(false, `${what} should be refused`);
  } catch (e) {
    check(String((e as Error).message).includes(text), `${what} refused: ${(e as Error).message}`);
  }
};

for (const t of [trader, fader, creator]) if ((await t.balance()) < 30 * U) await t.deposit(30 * U);
console.log("balances", await Promise.all([trader, fader, creator].map((t) => t.balance().then((b) => b / U))));

// ---- pre-market ----
await trader.order(takeId, market, "buy", "yes", 6200, 10 * U);
await creator.order(takeId, market, "buy", "yes", 5800, 5 * U);
await fader.order(takeId, market, "buy", "no", 4500, 12 * U);
await expectErr("a sell in the pre-market", () => trader.order(takeId, market, "sell", "yes", 6000, U), "pre-market only takes buys");
await expectErr("a buy beyond the balance", () => fader.order(takeId, market, "buy", "no", 5000, 500 * U), "not enough mUSDC");
let book = await trader.book(takeId);
console.log("indicative", book.indicative, "bids", book.bids, "asks", book.asks);
check(book.indicative?.volume === 12 * U, "indicative auction: 12 pairs");

while ((book = await trader.book(takeId)).phase !== "live") await sleep(2000);
console.log("live at clearing", book.clearingYesPriceBps, "remaining bids", book.bids, "asks", book.asks);
check(book.clearingYesPriceBps === 5650, "cleared at 0.565 (middle of the tied range)");
const m = await trader.program.account.market.fetch(new PublicKey(market));
check(m.pairs.toNumber() === 12 * U && m.auctionYes.toNumber() === 12 * U, "chain: 12 pairs from the auction");

// ---- live ----
const ask = await trader.order(takeId, market, "sell", "yes", 7000, 4 * U);
check(ask.status === "open", "a sell rests on the book");
const hit = await fader.order(takeId, market, "buy", "yes", 7200, 3 * U);
check(hit.filled === 3 * U, "a crossing buy fills 3 at the resting price");
const merge = await fader.order(takeId, market, "sell", "no", 3000, 5 * U);
check(merge.filled === 1 * U, "selling No against the rest of the Yes ask merges 1 pair");
await expectErr("selling more shares than held", () => creator.order(takeId, market, "sell", "yes", 9000, 50 * U), "shares free to sell");
const resting = await creator.order(takeId, market, "buy", "yes", 4000, 2 * U);
await creator.cancel(resting.nonce);
// The creator's pre-market order rests on with its unfilled remainder; only the cancelled one goes.
check(!(await creator.openOrders(takeId)).some((o: { nonce: string }) => o.nonce === resting.nonce), "an off-chain cancel removes the order");
await sleep(8000);
const pos = async (t: Trader) => {
  const p = await t.program.account.position.fetchNullable(exchangePdas.position(new PublicKey(market), t.kp.publicKey));
  return p ? { yes: p.yes.toNumber() / U, no: p.no.toNumber() / U } : null;
};
console.log("positions", { trader: await pos(trader), fader: await pos(fader), creator: await pos(creator) });
console.log("book", await trader.book(takeId));
