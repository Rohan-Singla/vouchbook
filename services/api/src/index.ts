import type { RedisClient } from "bun";
import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { MARKETS_CHANNEL } from "@backtake/shared";
import { allow, redisSubscriber } from "@backtake/db";
import { IP_HEADER, clientIp, isLoopback } from "./lib/http";

// Every route module exports Web-standard handlers named by HTTP method (GET, POST, ...).
type Handler = (req: Request) => Response | Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PATCH" | "DELETE", Handler>>;

const routes: Record<string, () => Promise<RouteModule>> = {
  "/api/activity": () => import("./routes/activity"),
  "/api/admin/me": () => import("./routes/admin-me"),
  "/api/bookmarks": () => import("./routes/bookmarks"),
  "/api/calls": () => import("./routes/calls"),
  "/api/candles": () => import("./routes/candles"),
  "/api/comments": () => import("./routes/comments"),
  "/api/feed": () => import("./routes/feed"),
  "/api/feedback": () => import("./routes/feedback"),
  "/api/flows": () => import("./routes/flows"),
  "/api/fng": () => import("./routes/fng"),
  "/api/follows": () => import("./routes/follows"),
  "/api/fund": () => import("./routes/fund"),
  "/api/leaderboard": () => import("./routes/leaderboard"),
  "/api/majors": () => import("./routes/majors"),
  "/api/markets": () => import("./routes/markets"),
  "/api/moderation": () => import("./routes/moderation"),
  "/api/news": () => import("./routes/news"),
  "/api/notifications": () => import("./routes/notifications"),
  "/api/pool": () => import("./routes/pool"),
  "/api/relative": () => import("./routes/relative"),
  "/api/review": () => import("./routes/review"),
  "/api/review/moderate": () => import("./routes/review-moderate"),
  "/api/review/calls": () => import("./routes/review-calls"),
  "/api/submissions": () => import("./routes/submissions"),
  "/api/tokens": () => import("./routes/tokens"),
  "/api/trader": () => import("./routes/trader"),
  "/api/trader-names": () => import("./routes/trader-names"),
  "/api/verified": () => import("./routes/verified"),
  "/api/xpost": () => import("./routes/xpost"),
  "/api/xprofile": () => import("./routes/xprofile"),
  "/rpc": () => import("./routes/rpc"),
};

export const app = new Hono();
app.use(logger());
app.get("/health", (c) => c.json({ ok: true }));

/**
 * Per-visitor request limits, on top of the per-action ones inside routes (submissions, comments,
 * feedback, the faucet, /rpc). Generous for a person clicking around; they stop scripts from
 * burning the CoinGecko and X quotas by varying query strings past the cache, or hammering the
 * database. A loopback or unknown address means the real visitor could not be worked out, so it is
 * not limited here: limiting it would throttle every visitor at once.
 */
const LIMITS = {
  /** Every /api route. */
  all: { max: 600, windowSecs: 60 },
  /**
   * Routes that call CoinGecko or X on a cache miss. One Markets page makes three of these per card
   * (candles, pool, creator profile), so this must sit well above three times the listed markets.
   */
  upstream: { max: 300, windowSecs: 60 },
};
const UPSTREAM = new Set(["/api/candles", "/api/pool", "/api/tokens", "/api/relative", "/api/majors", "/api/news", "/api/fng", "/api/xpost", "/api/xprofile"]);
// "unknown" (no socket address) is exempt from the request limits too; never from the admin lockout.
const isLocal = (ip: string) => isLoopback(ip) || ip === "unknown";
const tooMany = (secs: number) => Response.json({ error: "too many requests; slow down and try again shortly" }, { status: 429, headers: { "retry-after": String(secs) } });

app.use("/api/*", async (c, next) => {
  const ip = clientIp(c.req.raw);
  if (!isLocal(ip)) {
    if (!(await allow(`api:${ip}`, LIMITS.all.max, LIMITS.all.windowSecs))) return tooMany(LIMITS.all.windowSecs);
    if (UPSTREAM.has(c.req.path) && !(await allow(`up:${ip}`, LIMITS.upstream.max, LIMITS.upstream.windowSecs))) return tooMany(LIMITS.upstream.windowSecs);
  }
  await next();
});

for (const [path, load] of Object.entries(routes)) {
  const mod = await load();
  for (const method of ["GET", "POST", "PATCH", "DELETE"] as const) {
    const handler = mod[method];
    if (handler) app.on(method, path, (c) => handler(c.req.raw));
  }
}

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
if (!PROXY_HEADER && process.env.NODE_ENV !== "test")
  console.warn(
    "TRUST_PROXY_HEADER is not set. Fine when callers reach this port directly; behind a tunnel or proxy every " +
      "direct caller looks like loopback and skips the rate limits and the admin token lockout.",
  );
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

/** Live-update sockets per visitor, and subscribe messages per socket per 10 seconds. */
const WS_PER_IP = 20;
const WS_MESSAGES = 100;
const sockets = new Map<string, number>();

const server = Bun.serve<{ topics: Set<string>; ip: string; window: number; messages: number }>({
  port: Number(process.env.PORT ?? 4000),
  // Nothing the app sends is near this; a cap here also covers chunked bodies with no content-length.
  maxRequestBodySize: 1024 * 1024,
  fetch(req, srv) {
    if (new URL(req.url).pathname === "/ws") {
      const ip = clientIpOf(req, srv);
      if (!isLocal(ip) && (sockets.get(ip) ?? 0) >= WS_PER_IP) return tooMany(60);
      return srv.upgrade(req, { data: { topics: new Set(), ip, window: 0, messages: 0 } }) ? undefined : new Response("upgrade failed", { status: 400 });
    }
    const headers = new Headers(req.headers);
    headers.set(IP_HEADER, clientIpOf(req, srv));
    headers.delete("x-proxy-secret");
    return app.fetch(new Request(req, { headers }));
  },
  websocket: {
    open(ws) {
      sockets.set(ws.data.ip, (sockets.get(ws.data.ip) ?? 0) + 1);
    },
    close(ws) {
      const n = (sockets.get(ws.data.ip) ?? 1) - 1;
      if (n > 0) sockets.set(ws.data.ip, n);
      else sockets.delete(ws.data.ip);
    },
    message(ws, raw) {
      // A page sends a handful of subscribe messages; a flood is a script, so the socket is closed.
      const window = Math.floor(Date.now() / 10_000);
      if (window !== ws.data.window) (ws.data.window = window), (ws.data.messages = 0);
      if (++ws.data.messages > WS_MESSAGES) return ws.close(1008, "too many messages");
      try {
        const msg = JSON.parse(String(raw)) as { subscribe?: string; unsubscribe?: string };
        const ok = (t?: string): t is string =>
          !!t && (t === MARKETS_CHANNEL || /^market:\d{1,10}$/.test(t) || /^notify:[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(t));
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
  let update: { takeId?: number; notify?: string };
  try {
    update = JSON.parse(message);
  } catch {
    return;
  }
  // A new notification for one wallet: only that wallet's topic hears it.
  if (typeof update.notify === "string") return void server.publish(`notify:${update.notify}`, JSON.stringify({ topic: `notify:${update.notify}` }));
  server.publish(MARKETS_CHANNEL, JSON.stringify({ ...update, topic: MARKETS_CHANNEL }));
  if (Number.isInteger(update.takeId)) server.publish(`market:${update.takeId}`, JSON.stringify({ ...update, topic: `market:${update.takeId}` }));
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
    await client.subscribe(MARKETS_CHANNEL, relay);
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
// Logged calls are scored in one place only: the machine that sets CALLS_SCORER=1.
if (process.env.CALLS_SCORER === "1") (await import("./lib/calls")).startScorer();
