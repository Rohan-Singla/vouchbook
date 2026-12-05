import type { RedisClient } from "bun";
import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { LIVE_CHANNEL, MARKETS_CHANNEL } from "@backtake/shared";
import { redisSubscriber } from "@backtake/db";
import { IP_HEADER } from "./lib/http";

// Every route module exports Web-standard handlers named by HTTP method (GET, POST, ...).
type Handler = (req: Request) => Response | Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PATCH" | "DELETE", Handler>>;

const routes: Record<string, () => Promise<RouteModule>> = {
  "/api/activity": () => import("./routes/activity"),
  "/api/admin/me": () => import("./routes/admin-me"),
  "/api/candles": () => import("./routes/candles"),
  "/api/comments": () => import("./routes/comments"),
  "/api/feedback": () => import("./routes/feedback"),
  "/api/flows": () => import("./routes/flows"),
  "/api/fng": () => import("./routes/fng"),
  "/api/fund": () => import("./routes/fund"),
  "/api/leaderboard": () => import("./routes/leaderboard"),
  "/api/majors": () => import("./routes/majors"),
  "/api/markets": () => import("./routes/markets"),
  "/api/moderation": () => import("./routes/moderation"),
  "/api/news": () => import("./routes/news"),
  "/api/pool": () => import("./routes/pool"),
  "/api/relative": () => import("./routes/relative"),
  "/api/review": () => import("./routes/review"),
  "/api/review/moderate": () => import("./routes/review-moderate"),
  "/api/submissions": () => import("./routes/submissions"),
  "/api/tokens": () => import("./routes/tokens"),
  "/api/verified": () => import("./routes/verified"),
  "/api/xpost": () => import("./routes/xpost"),
  "/api/xprofile": () => import("./routes/xprofile"),
  "/rpc": () => import("./routes/rpc"),
};

export const app = new Hono();
app.use(logger());
app.get("/health", (c) => c.json({ ok: true }));

for (const [path, load] of Object.entries(routes)) {
  const mod = await load();
  for (const method of ["GET", "POST", "PATCH", "DELETE"] as const) {
    const handler = mod[method];
    if (handler) app.on(method, path, (c) => handler(c.req.raw));
  }
}

// The order book lives in the matcher (services/matcher), which only listens locally.
const MATCHER_URL = process.env.MATCHER_URL ?? "http://127.0.0.1:4100";
app.all("/api/exchange/*", async (c) => {
  const url = new URL(c.req.url);
  const target = `${MATCHER_URL}${url.pathname.slice("/api/exchange".length)}${url.search}`;
  try {
    const res = await fetch(target, {
      method: c.req.method,
      headers: { "content-type": "application/json" },
      body: c.req.method === "GET" ? undefined : await c.req.text(),
    });
    return new Response(res.body, { status: res.status, headers: { "content-type": "application/json" } });
  } catch {
    return c.json({ error: "the order book is unavailable" }, 503);
  }
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal error" }, 500);
});

/**
 * Live updates: a browser opens /ws and sends {"subscribe": "markets"} or {"subscribe": "market:12"}.
 * One Valkey subscription per API process relays the projector's updates to those topics, so the
 * fan-out cost is per process, not per viewer.
 */
/**
 * Rate limits key on the caller's IP, so it must not come from a header the caller controls. By
 * default it is the socket address. Behind a hosting edge that every request must pass through,
 * TRUST_PROXY_HEADER names the header that edge sets (e.g. "x-forwarded-for"); its last entry is
 * the one the edge appended, earlier entries come from the client.
 */
const PROXY_HEADER = process.env.TRUST_PROXY_HEADER?.toLowerCase();
/**
 * The web app forwards /api and /rpc, so behind it every caller has the app host's address. Its
 * proxy (apps/web/src/proxy.ts) sends the visitor's IP in x-client-ip with PROXY_SECRET, and only
 * a request carrying that secret may name its IP that way.
 */
const PROXY_SECRET = process.env.PROXY_SECRET ? Buffer.from(process.env.PROXY_SECRET) : null;
const fromApp = (req: Request) => {
  const sent = Buffer.from(req.headers.get("x-proxy-secret") ?? "");
  return PROXY_SECRET && sent.length === PROXY_SECRET.length && timingSafeEqual(sent, PROXY_SECRET);
};
function clientIpOf(req: Request, srv: Bun.Server<unknown>): string {
  if (fromApp(req)) {
    const ip = req.headers.get("x-client-ip")?.trim();
    if (ip) return ip;
  }
  const fromEdge = PROXY_HEADER ? req.headers.get(PROXY_HEADER)?.split(",").pop()?.trim() : undefined;
  return fromEdge || srv.requestIP(req)?.address || "unknown";
}

const server = Bun.serve<{ topics: Set<string> }>({
  port: Number(process.env.PORT ?? 4000),
  // Nothing the app sends is near this; a cap here also covers chunked bodies with no content-length.
  maxRequestBodySize: 1024 * 1024,
  fetch(req, srv) {
    if (new URL(req.url).pathname === "/ws") {
      return srv.upgrade(req, { data: { topics: new Set() } }) ? undefined : new Response("upgrade failed", { status: 400 });
    }
    const headers = new Headers(req.headers);
    headers.set(IP_HEADER, clientIpOf(req, srv));
    headers.delete("x-proxy-secret");
    return app.fetch(new Request(req, { headers }));
  },
  websocket: {
    message(ws, raw) {
      try {
        const msg = JSON.parse(String(raw)) as { subscribe?: string; unsubscribe?: string };
        const ok = (t?: string): t is string => !!t && (t === MARKETS_CHANNEL || /^(market|book):\d{1,10}$/.test(t));
        if (ok(msg.subscribe) && ws.data.topics.size < 50) ws.subscribe(msg.subscribe), ws.data.topics.add(msg.subscribe);
        if (ok(msg.unsubscribe)) ws.unsubscribe(msg.unsubscribe), ws.data.topics.delete(msg.unsubscribe);
      } catch {
        // Ignore anything that is not a subscribe message.
      }
    },
  },
});

// The projector publishes every market update on MARKETS_CHANNEL with its takeId inside. Each
// copy sent to a browser names its topic, so a page on both topics handles each copy once.
function relay(message: string) {
  let update: { takeId?: number };
  try {
    update = JSON.parse(message);
  } catch {
    return;
  }
  server.publish(MARKETS_CHANNEL, JSON.stringify({ ...update, topic: MARKETS_CHANNEL }));
  if (Number.isInteger(update.takeId)) server.publish(`market:${update.takeId}`, JSON.stringify({ ...update, topic: `market:${update.takeId}` }));
}

// The matcher publishes each market's book (throttled) for the book:<id> topic.
function relayBook(message: string) {
  let book: { takeId?: number };
  try {
    book = JSON.parse(message);
  } catch {
    return;
  }
  if (Number.isInteger(book.takeId)) server.publish(`book:${book.takeId}`, JSON.stringify({ ...book, topic: `book:${book.takeId}` }));
}

// Live updates are an extra: if Valkey is down, the API serves everything else and keeps retrying.
// Bun's client gives up after its reconnect attempts and runs onclose, and a reconnect drops the
// subscription, so either one rebuilds it on a fresh client; only the newest client may trigger that.
let live: RedisClient | null = null;
async function subscribeLive(delay = 1000): Promise<void> {
  const old = live;
  const client = (live = redisSubscriber());
  old?.close();
  let retried = false;
  const retry = (why: string) => {
    // onclose and onconnect can both fire for one client; it is replaced once.
    if (live !== client || retried) return;
    retried = true;
    console.error(`live updates unavailable (${why}); retrying in ${delay / 1000}s`);
    setTimeout(() => live === client && subscribeLive(Math.min(delay * 2, 60_000)), delay);
  };
  try {
    await client.subscribe(LIVE_CHANNEL, relay);
    await client.subscribe(`${LIVE_CHANNEL}:book`, relayBook);
    console.log("live updates on");
    // Back to a short delay only if the subscription then holds; one that drops at once keeps backing off.
    setTimeout(() => (delay = 1000), 30_000);
    client.onclose = (e) => retry(e?.message ?? "connection closed");
    // A reconnect does not restore subscriptions (seen with Valkey restarted under a running API),
    // so a reconnected client is replaced by a freshly subscribed one.
    client.onconnect = () => retry("reconnected without its subscription");
  } catch (e) {
    retry((e as Error).message);
  }
}
subscribeLive();

console.log(`api on :${server.port}`);
