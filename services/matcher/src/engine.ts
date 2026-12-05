/**
 * The matcher's state: one in-memory book per market, rebuilt from Postgres at start, and a
 * settlement queue per market that sends its matches to the chain in the order they were made.
 * Markets settle in parallel: settlement writes only that market and its traders on chain.
 *
 * Matching is synchronous, so two orders arriving together can never both take the same liquidity.
 * Postgres is the record (orders, fills); the chain is the truth about money: an order is only
 * accepted if the owner's exchange balance (or position, for a sell) covers it after everything
 * already reserved by their open orders and unsettled matches.
 */
import { PublicKey } from "@solana/web3.js";
import type { TransactionSQL } from "bun";
import { pg, redis } from "@backtake/db";
import { positionOf, traderBalances, verifyBytes } from "@backtake/chain";
import { BPS, LIVE_CHANNEL, UNIT, maxBuyCost, mulBps, orderMessage, type Order, type OrderSide, type Outcome } from "@backtake/shared";
import { Book, takerPrice, yesPx, type BookOrder, type Match } from "./book";
import { chainFilled, errorName, ex, openLive, settleOne } from "./settle";
import { cancelMessage } from "./messages";
export { cancelMessage };

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const now = () => Math.floor(Date.now() / 1000);
/** Smallest order: 0.01 share. */
const MIN_SIZE = UNIT / 100;
/** Orders must stay valid a little while, or they would expire on their way to the chain. */
const MIN_EXPIRY_SECS = 30;
/** The chain's clock can trail ours; the auction waits this long past its end. */
const CLOCK_MARGIN_SECS = 3;

type Phase = "auction" | "opening" | "live" | "refunded" | "closed";

interface Mkt {
  takeId: number;
  market: PublicKey;
  minTotal: number;
  auctionEnd: number;
  tradingEnd: number;
  phase: Phase;
  book: Book;
  clearingBps: number | null;
  lastYesBps: number | null;
}

interface Pending {
  fillId: number;
  takeId: number;
  taker: BookOrder;
  maker: BookOrder;
  size: number;
  takerPriceBps: number;
  /** What each side pays in, for reservations: buyer cost incl. fee for a taker buy. */
  reserve: Map<string, { usdc: number; shares: { outcome: Outcome; n: number } | null }>;
}

const markets = new Map<number, Mkt>();
const sigs = new Map<string, Uint8Array>();
const key = (owner: string, nonce: string) => `${owner}:${nonce}`;
const queues = new Map<number, Pending[]>();
const enqueue = (p: Pending) => (queues.get(p.takeId) ?? queues.set(p.takeId, []).get(p.takeId)!).push(p);
function* pending() {
  for (const q of queues.values()) yield* q;
}
let seq = 0;

export class OrderError extends Error {}

const toOrder = (o: BookOrder): Order => ({ owner: o.owner, side: o.side, outcome: o.outcome, priceBps: o.priceBps, size: o.size, nonce: o.nonce, expiry: o.expiry });

// ---------- loading ----------

export async function loadMarkets() {
  const rows = await pg()`SELECT * FROM book_markets WHERE phase IN ('auction', 'live')`;
  for (const r of rows) {
    const takeId = Number(r.take_id);
    if (markets.has(takeId)) continue;
    const m: Mkt = {
      takeId,
      market: new PublicKey(r.market),
      minTotal: Number(r.min_total),
      auctionEnd: Number(r.auction_end_ts),
      tradingEnd: Number(r.trading_end_ts),
      phase: r.phase,
      book: new Book(),
      clearingBps: r.clearing_bps,
      lastYesBps: null,
    };
    // A crash between opening the market on chain and recording it here leaves it 'auction'.
    if (m.phase === "auction" && now() > m.auctionEnd) {
      const chain = await ex.account.market.fetchNullable(m.market);
      if (chain && Object.keys(chain.phase)[0] === "live") m.phase = "live";
    }
    for (const o of await pg()`SELECT * FROM orders WHERE take_id = ${takeId} AND status = 'open' ORDER BY seq`) {
      const bo: BookOrder = {
        owner: o.owner,
        nonce: String(o.nonce),
        side: o.side,
        outcome: o.outcome,
        priceBps: o.price_bps,
        size: Number(o.size),
        remaining: Number(o.size) - Number(o.filled),
        expiry: Number(o.expiry),
        seq: ++seq,
      };
      sigs.set(key(bo.owner, bo.nonce), Buffer.from(o.signature, "base64"));
      m.book.add(bo);
    }
    const [last] = await pg()`SELECT yes_price_bps FROM fills WHERE take_id = ${takeId} AND status <> 'failed' ORDER BY id DESC LIMIT 1`;
    m.lastYesBps = last?.yes_price_bps ?? null;
    markets.set(takeId, m);
    log(`market #${takeId} loaded: ${m.phase}, ${m.book.all().length} open orders`);
  }
}

/** Matches made but not settled when the process stopped. */
export async function resumePending() {
  const rows = await pg()`
    SELECT f.*, t.side AS t_side, t.outcome AS t_outcome, t.price_bps AS t_price, t.size AS t_size, t.expiry AS t_expiry, t.signature AS t_sig,
           m.side AS m_side, m.outcome AS m_outcome, m.price_bps AS m_price, m.size AS m_size, m.expiry AS m_expiry, m.signature AS m_sig
    FROM fills f
    JOIN orders t ON t.owner = f.taker AND t.nonce = f.taker_nonce
    JOIN orders m ON m.owner = f.maker AND m.nonce = f.maker_nonce
    WHERE f.status = 'pending' ORDER BY f.id`;
  for (const r of rows) {
    const mk = (p: "t" | "m", owner: string, nonce: string): BookOrder => ({
      owner,
      nonce: String(nonce),
      side: r[`${p}_side`],
      outcome: r[`${p}_outcome`],
      priceBps: r[`${p}_price`],
      size: Number(r[`${p}_size`]),
      remaining: 0,
      expiry: Number(r[`${p}_expiry`]),
      seq: 0,
    });
    const taker = mk("t", r.taker, r.taker_nonce);
    const maker = mk("m", r.maker, r.maker_nonce);
    sigs.set(key(taker.owner, taker.nonce), Buffer.from(r.t_sig, "base64"));
    sigs.set(key(maker.owner, maker.nonce), Buffer.from(r.m_sig, "base64"));
    const yes = r.yes_price_bps;
    enqueue({ fillId: Number(r.id), takeId: Number(r.take_id), taker, maker, size: Number(r.size), takerPriceBps: taker.outcome === "yes" ? yes : BPS - yes, reserve: reservesOf({ taker, maker, size: Number(r.size), yesPriceBps: yes, kind: r.kind }, r.auction) });
  }
  if (rows.length) log(`resuming ${rows.length} unsettled matches`);
  kick();
}

// ---------- reservations ----------

/** What a match will take from each side when it settles: mUSDC paid in, or shares sold. */
function reservesOf(m: Match, auction: boolean): Pending["reserve"] {
  const out: Pending["reserve"] = new Map();
  const tp = takerPrice(m);
  for (const [o, px, isTaker] of [[m.taker, tp, true], [m.maker, BPS - tp, false]] as const) {
    // A maker in a normal trade trades at the taker's price, not the complement.
    const own = m.kind === "normal" ? tp : px;
    if (o.side === "buy") {
      const cost = mulBps(m.size, own, true);
      out.set(o.owner, { usdc: cost + (isTaker && !auction ? maxBuyCost(m.size, own) - cost : 0), shares: null });
    } else {
      out.set(o.owner, { usdc: 0, shares: { outcome: o.outcome, n: m.size } });
    }
  }
  return out;
}

/** mUSDC an owner has committed: open buys at their limits plus fees, and unsettled matches. */
function reservedUsdc(owner: string) {
  let n = 0;
  for (const m of markets.values()) for (const o of m.book.all()) if (o.owner === owner && o.side === "buy") n += maxBuyCost(o.remaining, o.priceBps);
  for (const p of pending()) n += p.reserve.get(owner)?.usdc ?? 0;
  return n;
}

function reservedShares(owner: string, takeId: number, outcome: Outcome) {
  let n = 0;
  const m = markets.get(takeId);
  for (const o of m?.book.all() ?? []) if (o.owner === owner && o.side === "sell" && o.outcome === outcome) n += o.remaining;
  for (const p of queues.get(takeId) ?? []) {
    const r = p.reserve.get(owner)?.shares;
    if (r?.outcome === outcome) n += r.n;
  }
  return n;
}

// ---------- orders ----------

export interface OrderInput {
  takeId: number;
  owner: string;
  side: OrderSide;
  outcome: Outcome;
  priceBps: number;
  size: number;
  nonce: string;
  expiry: number;
  /** base64 */
  signature: string;
}

export async function placeOrder(input: OrderInput) {
  const m = markets.get(input.takeId);
  if (!m) throw new OrderError("this market does not trade on the order book");
  if (m.phase === "opening") throw new OrderError("the market is opening; try again in a few seconds");
  if (m.phase !== "auction" && m.phase !== "live") throw new OrderError("this market is not taking orders");
  const t = now();
  if (t >= m.tradingEnd) throw new OrderError("trading has ended");
  if (!["buy", "sell"].includes(input.side) || !["yes", "no"].includes(input.outcome)) throw new OrderError("bad side or outcome");
  if (!Number.isInteger(input.priceBps) || input.priceBps < 1 || input.priceBps > 9999) throw new OrderError("price must be between 0.0001 and 0.9999");
  if (!Number.isSafeInteger(input.size) || input.size < MIN_SIZE) throw new OrderError("size must be at least 0.01 share");
  if (!/^\d{1,19}$/.test(input.nonce) || BigInt(input.nonce) >= 2n ** 64n) throw new OrderError("bad nonce");
  if (!Number.isSafeInteger(input.expiry) || input.expiry < t + MIN_EXPIRY_SECS) throw new OrderError("the order expires too soon");
  if (m.phase === "auction" && input.side !== "buy") throw new OrderError("the pre-market only takes buys");
  let owner: PublicKey;
  try {
    owner = new PublicKey(input.owner);
  } catch {
    throw new OrderError("bad owner");
  }
  const order: Order = { owner: input.owner, side: input.side, outcome: input.outcome, priceBps: input.priceBps, size: input.size, nonce: input.nonce, expiry: input.expiry };
  const sig = Buffer.from(input.signature ?? "", "base64");
  if (!verifyBytes(owner, new TextEncoder().encode(orderMessage(order, m.market.toBase58())), sig)) throw new OrderError("the signature does not match the order");

  const [dup] = await pg()`SELECT 1 FROM orders WHERE owner = ${order.owner} AND nonce = ${order.nonce}`;
  if (dup || sigs.has(key(order.owner, order.nonce))) throw new OrderError("this nonce was already used");
  // Funds, against the chain, net of everything already committed. The chain read is the last
  // await before matching, so the check and the match see the same reservations.
  const held =
    order.side === "buy"
      ? ((await traderBalances([order.owner])).get(order.owner) ?? 0)
      : await positionOf(m.market, owner).then((p) => (p ? Number((order.outcome === "yes" ? p.yes : p.no).toString()) : 0));

  // Synchronous from here until the matches are recorded in memory.
  if (sigs.has(key(order.owner, order.nonce))) throw new OrderError("this nonce was already used");
  if (order.side === "buy") {
    const need = maxBuyCost(order.size, order.priceBps);
    const free = held - reservedUsdc(order.owner);
    if (free < need) throw new OrderError(`not enough mUSDC in your exchange balance: needs ${(need / UNIT).toFixed(2)}, free ${(Math.max(free, 0) / UNIT).toFixed(2)}`);
  } else {
    const free = held - reservedShares(order.owner, m.takeId, order.outcome);
    if (free < order.size) throw new OrderError(`you have ${(Math.max(free, 0) / UNIT).toFixed(2)} ${order.outcome} shares free to sell`);
  }
  if (m.phase !== "auction" && m.phase !== "live") throw new OrderError("this market is not taking orders");
  const bo: BookOrder = { ...order, remaining: order.size, seq: ++seq };
  sigs.set(key(order.owner, order.nonce), sig);
  const matches = m.phase === "live" ? m.book.take(bo) : (m.book.add(bo), []);
  if (matches.length) m.lastYesBps = matches.at(-1)!.yesPriceBps;

  await pg().begin(async (tx) => {
    await tx`
      INSERT INTO orders (owner, nonce, take_id, market, side, outcome, price_bps, size, filled, expiry, signature, status)
      VALUES (${order.owner}, ${order.nonce}, ${m.takeId}, ${m.market.toBase58()}, ${order.side}, ${order.outcome}, ${order.priceBps},
              ${order.size}, ${order.size - bo.remaining}, ${order.expiry}, ${input.signature}, ${bo.remaining === 0 ? "filled" : "open"})`;
    await recordMatches(tx, m, matches, false);
  });
  publish(m);
  kick();
  return { status: bo.remaining === 0 ? "filled" : "open", filled: order.size - bo.remaining, matches: matches.map((x) => ({ size: x.size, yesPriceBps: x.yesPriceBps, kind: x.kind })) };
}


async function recordMatches(tx: TransactionSQL, m: Mkt, matches: Match[], auction: boolean) {
  for (const x of matches) {
    for (const o of [x.taker, x.maker]) {
      await tx`UPDATE orders SET filled = ${o.size - o.remaining}, status = ${o.remaining === 0 ? "filled" : "open"}, updated_at = now()
               WHERE owner = ${o.owner} AND nonce = ${o.nonce}`;
    }
    const [row] = await tx`
      INSERT INTO fills (take_id, taker, taker_nonce, maker, maker_nonce, kind, size, yes_price_bps, auction)
      VALUES (${m.takeId}, ${x.taker.owner}, ${x.taker.nonce}, ${x.maker.owner}, ${x.maker.nonce}, ${x.kind}, ${x.size}, ${x.yesPriceBps}, ${auction})
      RETURNING id`;
    enqueue({ fillId: Number(row.id), takeId: m.takeId, taker: x.taker, maker: x.maker, size: x.size, takerPriceBps: takerPrice(x), reserve: reservesOf(x, auction) });
  }
}

export async function cancelOrder(owner: string, nonce: string, signature: string) {
  let pk: PublicKey;
  try {
    pk = new PublicKey(owner);
  } catch {
    throw new OrderError("bad owner");
  }
  if (!verifyBytes(pk, new TextEncoder().encode(cancelMessage(nonce)), Buffer.from(signature ?? "", "base64"))) throw new OrderError("the signature does not match");
  for (const m of markets.values()) {
    if (m.book.remove(owner, nonce)) {
      await pg()`UPDATE orders SET status = 'cancelled', updated_at = now() WHERE owner = ${owner} AND nonce = ${nonce} AND status = 'open'`;
      publish(m);
      return { cancelled: true };
    }
  }
  throw new OrderError("no open order with that nonce");
}


// ---------- settlement ----------

const workers = new Map<number, Promise<void>>();
/** Start a worker for every market with queued matches and none running. */
function kick() {
  for (const [takeId, q] of queues) {
    if (q.length && !workers.has(takeId)) workers.set(takeId, work(q).finally(() => workers.delete(takeId)));
  }
}
/** Resolves when every match queued so far for the market has been attempted. */
export async function drain(takeId: number) {
  while (queues.get(takeId)?.length || workers.has(takeId)) {
    kick();
    await workers.get(takeId);
  }
}

async function work(queue: Pending[]) {
  while (queue.length) {
    const p = queue[0];
    const m = markets.get(p.takeId);
    const taker = { ...toOrder(p.taker), sig: sigs.get(key(p.taker.owner, p.taker.nonce))! };
    const maker = { ...toOrder(p.maker), sig: sigs.get(key(p.maker.owner, p.maker.nonce))! };
    const market = m?.market ?? new PublicKey((await pg()`SELECT market FROM book_markets WHERE take_id = ${p.takeId}`)[0].market);
    try {
      const sig = await settleOne(market, taker, maker, p.size, p.takerPriceBps);
      await pg()`UPDATE fills SET status = 'settled', tx = ${sig}, settled_at = now() WHERE id = ${p.fillId}`;
      log(`#${p.takeId} fill ${p.fillId} settled: ${p.size / UNIT} @ ${p.takerPriceBps} ${sig.slice(0, 12)}`);
    } catch (e) {
      // A timeout can hide a transaction that landed: the taker's fill account then already counts it.
      const name = errorName(e);
      const [{ done }] = await pg()`SELECT COALESCE(sum(size), 0)::bigint AS done FROM fills
        WHERE taker = ${p.taker.owner} AND taker_nonce = ${p.taker.nonce} AND status = 'settled'`;
      const onChain = await chainFilled(p.taker.owner, p.taker.nonce).catch(() => null);
      if (onChain !== null && onChain >= Number(done) + p.size) {
        await pg()`UPDATE fills SET status = 'settled', settled_at = now() WHERE id = ${p.fillId}`;
        log(`#${p.takeId} fill ${p.fillId} settled (confirmed late)`);
      } else if (!/InsufficientBalance|InsufficientShares|OrderExpired|OrderCancelled|Overfill|NonceReused|MissingSignature|PriceOutsideLimit|TradingClosed|WrongPhase/.test(name) && (p as { tries?: number }).tries !== 3) {
        // Network trouble: try again shortly.
        (p as { tries?: number }).tries = ((p as { tries?: number }).tries ?? 0) + 1;
        log(`#${p.takeId} fill ${p.fillId} retrying after: ${name}`);
        await Bun.sleep(2000);
        continue;
      } else {
        await pg()`UPDATE fills SET status = 'failed', error = ${name} WHERE id = ${p.fillId}`;
        // An order that cannot settle (funds gone, cancelled on chain) leaves the book.
        for (const o of [p.taker, p.maker]) {
          m?.book.remove(o.owner, o.nonce);
          await pg()`UPDATE orders SET status = 'failed', updated_at = now() WHERE owner = ${o.owner} AND nonce = ${o.nonce} AND status = 'open'`;
        }
        if (m) publish(m);
        log(`#${p.takeId} fill ${p.fillId} FAILED: ${name}`);
      }
    }
    queue.shift();
  }
}

// ---------- lifecycle ----------

const busy = new Set<number>();

export async function tick() {
  await loadMarkets();
  // The keeper closes markets whose take ended early (an admin cancel, a void).
  if (markets.size) {
    const closed = await pg()`SELECT take_id FROM book_markets WHERE take_id IN ${pg()([...markets.keys()])} AND phase = 'closed'`;
    for (const r of closed) {
      const m = markets.get(Number(r.take_id));
      if (m && !busy.has(m.takeId)) await closeMarket(m, "closed");
    }
  }
  const t = now();
  // Each market steps on its own, so one auction waiting for its settlements holds up no other.
  for (const m of markets.values()) {
    if (busy.has(m.takeId)) continue;
    busy.add(m.takeId);
    step(m, t)
      .catch((e) => log(`#${m.takeId} tick failed:`, (e as Error).message))
      .finally(() => busy.delete(m.takeId));
  }
}

async function step(m: Mkt, t: number) {
  const expired = m.book.expire(t + 5);
  for (const o of expired) await pg()`UPDATE orders SET status = 'expired', updated_at = now() WHERE owner = ${o.owner} AND nonce = ${o.nonce} AND status = 'open'`;
  if (expired.length) publish(m);
  if (m.phase === "auction" && t >= m.auctionEnd + CLOCK_MARGIN_SECS) await runAuction(m);
  if (m.phase === "live" && t >= m.tradingEnd) await closeMarket(m, "closed");
}

async function runAuction(m: Mkt) {
  m.phase = "opening";
  await dropUnfunded(m);
  const c = m.book.clearing();
  if (!c || c.volume < m.minTotal * UNIT) {
    log(`#${m.takeId} auction: ${c ? `${c.volume / UNIT} matched` : "no overlap"}, minimum ${m.minTotal}; refunding (no money moved)`);
    await closeMarket(m, "refunded");
    return;
  }
  const result = m.book.auction()!;
  m.clearingBps = result.yesPriceBps;
  m.lastYesBps = result.yesPriceBps;
  await pg().begin((tx) => recordMatches(tx, m, result.matches, true));
  log(`#${m.takeId} auction clears at ${result.yesPriceBps} bps, ${c.volume / UNIT} pairs in ${result.matches.length} matches`);
  publish(m);
  kick();
  await drain(m.takeId);
  const [{ pairs }] = await pg()`SELECT COALESCE(sum(size), 0)::bigint AS pairs FROM fills WHERE take_id = ${m.takeId} AND auction AND status = 'settled'`;
  if (Number(pairs) < m.minTotal * UNIT) log(`#${m.takeId} auction: only ${Number(pairs) / UNIT} pairs settled, under the minimum ${m.minTotal}; opening anyway, the mints cannot be undone`);
  await openLive(m.market);
  m.phase = "live";
  await pg()`UPDATE book_markets SET phase = 'live', clearing_bps = ${m.clearingBps}, auction_pairs = ${Number(pairs)}, updated_at = now() WHERE take_id = ${m.takeId}`;
  log(`#${m.takeId} live`);
  publish(m);
}

/**
 * Pre-market orders can wait a long time, and a wallet can withdraw on chain meanwhile. Before the
 * auction clears, drop every order whose owner's balance no longer covers all their buys, so the
 * minimum is checked against matches that can settle. A withdrawal in the seconds between this
 * read and settlement can still fail a fill; `runAuction` logs that case.
 */
async function dropUnfunded(m: Mkt) {
  const owners = [...new Set(m.book.all().map((o) => o.owner))];
  if (!owners.length) return;
  const balances = await traderBalances(owners);
  for (const owner of owners) {
    if ((balances.get(owner) ?? 0) >= reservedUsdc(owner)) continue;
    for (const o of m.book.all().filter((x) => x.owner === owner)) {
      m.book.remove(o.owner, o.nonce);
      await pg()`UPDATE orders SET status = 'failed', updated_at = now() WHERE owner = ${o.owner} AND nonce = ${o.nonce} AND status = 'open'`;
    }
    log(`#${m.takeId} auction: dropped ${owner}'s orders, balance no longer covers them`);
  }
}

async function closeMarket(m: Mkt, phase: "refunded" | "closed") {
  const left = m.book.all();
  m.book = new Book();
  m.phase = phase;
  await pg()`UPDATE orders SET status = 'cancelled', updated_at = now() WHERE take_id = ${m.takeId} AND status = 'open'`;
  await pg()`UPDATE book_markets SET phase = ${phase}, updated_at = now() WHERE take_id = ${m.takeId}`;
  log(`#${m.takeId} ${phase}; ${left.length} open orders cancelled`);
  publish(m);
  markets.delete(m.takeId);
}

// ---------- views ----------

export function bookView(takeId: number) {
  const m = markets.get(takeId);
  if (!m) return null;
  const indicative = m.phase === "auction" ? m.book.clearing() : null;
  return {
    takeId,
    market: m.market.toBase58(),
    phase: m.phase,
    auctionEndTs: m.auctionEnd,
    tradingEndTs: m.tradingEnd,
    minTotal: m.minTotal,
    lastYesPriceBps: m.lastYesBps,
    clearingYesPriceBps: m.clearingBps,
    indicative,
    ...m.book.levels(),
  };
}

const lastPublish = new Map<number, ReturnType<typeof setTimeout>>();
/** Book updates to browsers, at most four a second per market. */
function publish(m: Mkt) {
  if (lastPublish.has(m.takeId)) return;
  lastPublish.set(
    m.takeId,
    setTimeout(() => {
      lastPublish.delete(m.takeId);
      const view = bookView(m.takeId) ?? { takeId: m.takeId, phase: m.phase, bids: [], asks: [] };
      redis()
        .publish(`${LIVE_CHANNEL}:book`, JSON.stringify(view))
        .catch((e) => log("book publish failed:", (e as Error).message));
    }, 250),
  );
}

export const yesPrice = yesPx;
export const marketIds = () => [...markets.keys()];
