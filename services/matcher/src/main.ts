/**
 * Matcher: the off-chain half of the order-book exchange. Takes signed orders, matches them in
 * memory (price-time priority), runs each market's opening auction, and settles every match on
 * chain through vouch_exchange. Internal HTTP only; the API forwards /api/exchange/* here.
 */
import { Hono } from "hono";
import { pg } from "@backtake/db";
import { UNIT } from "@backtake/shared";
import { traderBalances } from "@backtake/chain";
import { OrderError, bookView, cancelOrder, loadMarkets, marketIds, placeOrder, resumePending, tick, type OrderInput } from "./engine";
import { operator } from "./settle";

const TICK_MS = Number(process.env.TICK_MS ?? 2000);
const app = new Hono();

app.onError((err, c) => {
  if (err instanceof OrderError) return c.json({ error: err.message }, 400);
  console.error(err);
  return c.json({ error: "internal error" }, 500);
});

app.get("/health", (c) => c.json({ ok: true }));

app.post("/orders", async (c) => c.json(await placeOrder((await c.req.json()) as OrderInput)));

app.post("/cancel", async (c) => {
  const b = (await c.req.json()) as { owner: string; nonce: string; signature: string };
  return c.json(await cancelOrder(b.owner, String(b.nonce), b.signature));
});

/** Markets the matcher is running, with their phase. */
app.get("/markets", (c) => c.json({ markets: marketIds().map((id) => ({ takeId: id, phase: bookView(id)?.phase })) }));

app.get("/book", (c) => {
  const view = bookView(Number(c.req.query("takeId")));
  return view ? c.json(view) : c.json({ error: "not trading" }, 404);
});

/** An owner's orders, newest first; open ones first when `open=1`. */
app.get("/orders", async (c) => {
  const owner = c.req.query("owner") ?? "";
  const takeId = c.req.query("takeId");
  const rows = takeId
    ? await pg()`SELECT * FROM orders WHERE owner = ${owner} AND take_id = ${Number(takeId)} ORDER BY created_at DESC LIMIT 100`
    : await pg()`SELECT * FROM orders WHERE owner = ${owner} ORDER BY created_at DESC LIMIT 100`;
  return c.json({
    orders: rows.map((o: Record<string, any>) => ({
      takeId: Number(o.take_id),
      nonce: String(o.nonce),
      side: o.side,
      outcome: o.outcome,
      priceBps: o.price_bps,
      size: Number(o.size),
      filled: Number(o.filled),
      expiry: Number(o.expiry),
      status: o.status,
      createdAt: o.created_at,
    })),
  });
});

/** Recent matches on a market, newest first. */
app.get("/trades", async (c) => {
  const rows = await pg()`SELECT id, kind, size, yes_price_bps, auction, status, tx, created_at FROM fills
    WHERE take_id = ${Number(c.req.query("takeId"))} AND status <> 'failed' ORDER BY id DESC LIMIT 50`;
  return c.json({
    trades: rows.map((r: Record<string, any>) => ({ id: Number(r.id), kind: r.kind, size: Number(r.size), yesPriceBps: r.yes_price_bps, auction: r.auction, settled: r.status === "settled", tx: r.tx, at: r.created_at })),
  });
});

app.get("/account", async (c) => {
  const owner = c.req.query("owner") ?? "";
  const balance = (await traderBalances([owner]).catch(() => new Map())).get(owner) ?? 0;
  return c.json({ owner, balance: balance / UNIT });
});

await loadMarkets();
await resumePending();
const loop = async () => {
  await tick().catch((e) => console.error("tick:", e));
  setTimeout(loop, TICK_MS);
};
loop();

const server = Bun.serve({ port: Number(process.env.MATCHER_PORT ?? 4100), hostname: "127.0.0.1", fetch: app.fetch });
console.log(`matcher on :${server.port}, operator ${operator.publicKey.toBase58()}`);
