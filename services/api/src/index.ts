import { Hono } from "hono";
import { logger } from "hono/logger";
import { MARKETS_CHANNEL } from "@backtake/shared";
import { redisSubscriber } from "@backtake/db";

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
  "/api/review/queue": () => import("./routes/review-queue"),
  "/api/review/result": () => import("./routes/review-result"),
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

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal error" }, 500);
});

/**
 * Live updates: a browser opens /ws and sends {"subscribe": "markets"} or {"subscribe": "market:12"}.
 * One Valkey subscription per API process relays the projector's updates to those topics, so the
 * fan-out cost is per process, not per viewer.
 */
const server = Bun.serve<{ topics: Set<string> }>({
  port: Number(process.env.PORT ?? 4000),
  fetch(req, srv) {
    if (new URL(req.url).pathname === "/ws") {
      return srv.upgrade(req, { data: { topics: new Set() } }) ? undefined : new Response("upgrade failed", { status: 400 });
    }
    return app.fetch(req);
  },
  websocket: {
    message(ws, raw) {
      try {
        const msg = JSON.parse(String(raw)) as { subscribe?: string; unsubscribe?: string };
        const ok = (t?: string): t is string => !!t && (t === MARKETS_CHANNEL || /^market:\d{1,10}$/.test(t));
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
await redisSubscriber().subscribe(MARKETS_CHANNEL, (message) => {
  let update: { takeId?: number };
  try {
    update = JSON.parse(message);
  } catch {
    return;
  }
  server.publish(MARKETS_CHANNEL, JSON.stringify({ ...update, topic: MARKETS_CHANNEL }));
  if (Number.isInteger(update.takeId)) server.publish(`market:${update.takeId}`, JSON.stringify({ ...update, topic: `market:${update.takeId}` }));
});

console.log(`api on :${server.port}`);
