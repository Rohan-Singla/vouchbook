/**
 * House market maker (devnet): keeps a buy-Yes and a buy-No quote on every live market, SPREAD
 * either side of the last price, so a trader can always get in. Buying No is offering Yes, so it
 * needs no inventory: a taker on either side mints a new pair against it. Quotes are replaced
 * only when the price moves or one fills.
 *
 *   bun src/mm.ts            (uses keys/house.json; deposit mUSDC into the exchange first)
 */
import { BPS, UNIT, exchangePdas } from "@backtake/shared";
import { Trader } from "./client";
import { loadKeypair } from "./settle";

const SPREAD = Number(process.env.MM_SPREAD_BPS ?? 200);
const SIZE = Number(process.env.MM_SIZE ?? 10) * UNIT;
const EVERY_MS = Number(process.env.MM_EVERY_MS ?? 10_000);
const house = new Trader(loadKeypair(process.env.MM_KEY ?? "house"));
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

/** The quotes we have out, per market. */
const quotes = new Map<number, { fair: number; nonces: string[] }>();

async function liveMarkets(): Promise<number[]> {
  const res = await fetch(`${house.api}/api/exchange/markets`);
  const { markets } = (await res.json()) as { markets: { takeId: number; phase: string }[] };
  return markets.filter((m) => m.phase === "live").map((m) => m.takeId);
}

async function quote(takeId: number) {
  const book = await house.book(takeId);
  const fair = book.lastYesPriceBps ?? book.clearingYesPriceBps ?? 5000;
  const mine = quotes.get(takeId);
  const open = new Set((await house.openOrders(takeId)).map((o) => o.nonce));
  if (mine && mine.fair === fair && mine.nonces.every((n) => open.has(n))) return;
  // Pull what is left of the old quotes, then quote around the new price.
  for (const n of open) await house.cancel(n).catch(() => {});
  const bid = Math.max(100, fair - SPREAD);
  const ask = Math.min(9900, fair + SPREAD);
  const market = exchangePdas.market(takeId).toBase58();
  const ttl = Math.max(60, Math.min(3600, book.tradingEndTs - Math.floor(Date.now() / 1000)));
  const placed = await Promise.allSettled([
    house.order(takeId, market, "buy", "yes", bid, SIZE, ttl),
    house.order(takeId, market, "buy", "no", BPS - ask, SIZE, ttl),
  ]);
  const nonces = placed.flatMap((p) => (p.status === "fulfilled" && p.value.status === "open" ? [p.value.nonce] : []));
  for (const p of placed) if (p.status === "rejected") log(`#${takeId} quote refused: ${(p.reason as Error).message}`);
  quotes.set(takeId, { fair, nonces });
  log(`#${takeId} quoting ${(bid / BPS).toFixed(2)} / ${(ask / BPS).toFixed(2)} around ${(fair / BPS).toFixed(2)}`);
}

log(`market maker ${house.owner}: balance ${(await house.balance()) / UNIT} mUSDC, spread ${SPREAD} bps, size ${SIZE / UNIT}`);
for (;;) {
  try {
    for (const id of await liveMarkets()) await quote(id).catch((e) => log(`#${id} failed: ${(e as Error).message}`));
  } catch (e) {
    log("cycle failed:", (e as Error).message);
  }
  await Bun.sleep(EVERY_MS);
}
