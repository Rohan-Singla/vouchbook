import { PublicKey } from "@solana/web3.js";
import { allow, pg } from "@backtake/db";
import { bad, clientIp, query } from "../lib/http";

/** Push services issue https endpoints; anything else is not a browser subscription. */
const validEndpoint = (s: unknown): s is string => typeof s === "string" && s.length <= 1000 && /^https:\/\/[^\s]+$/.test(s);
const validWallet = (s: unknown) => {
  try {
    return typeof s === "string" && new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
};

/** Public: the VAPID key a browser subscribes with; with ?endpoint=, the wallets that browser follows. */
export async function GET(req: Request) {
  const endpoint = query(req).get("endpoint");
  const following = validEndpoint(endpoint) ? (await pg()`SELECT wallet FROM push_follows WHERE endpoint = ${endpoint}`).map((r: any) => r.wallet as string) : [];
  return Response.json({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null, following }, { headers: { "cache-control": "no-store" } });
}

/**
 * { subscription, wallet? } saves this browser's subscription and the wallet it trades with, so it
 * hears about that wallet's markets. { endpoint, follow: wallet, on } follows or unfollows a trader.
 * Everything notified is public on chain, so neither needs a signature.
 */
export async function POST(req: Request) {
  if (!(await allow(`push:${clientIp(req)}`, 60, 3600))) return bad("too many changes; try again later", 429);
  const b = (await req.json().catch(() => ({}))) as {
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    wallet?: string;
    endpoint?: string;
    follow?: string;
    on?: boolean;
  };
  if (b.subscription) {
    const { endpoint, keys } = b.subscription;
    if (!validEndpoint(endpoint) || !keys?.p256dh || !keys.auth || keys.p256dh.length > 200 || keys.auth.length > 100) return bad("bad subscription");
    const wallet = validWallet(b.wallet) ? b.wallet! : null;
    await pg()`INSERT INTO push_subs (endpoint, p256dh, auth, wallet) VALUES (${endpoint}, ${keys.p256dh}, ${keys.auth}, ${wallet})
      ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, wallet = EXCLUDED.wallet`;
    return Response.json({ ok: true });
  }
  if (b.follow !== undefined) {
    if (!validEndpoint(b.endpoint) || !validWallet(b.follow)) return bad("bad follow");
    if (b.on) {
      const [sub] = await pg()`SELECT 1 FROM push_subs WHERE endpoint = ${b.endpoint}`;
      if (!sub) return bad("turn on notifications first", 409);
      const [{ n }] = await pg()`SELECT count(*)::int AS n FROM push_follows WHERE endpoint = ${b.endpoint}`;
      if (n >= 100) return bad("you follow 100 traders already");
      await pg()`INSERT INTO push_follows (endpoint, wallet) VALUES (${b.endpoint}, ${b.follow}) ON CONFLICT DO NOTHING`;
    } else await pg()`DELETE FROM push_follows WHERE endpoint = ${b.endpoint} AND wallet = ${b.follow}`;
    return Response.json({ ok: true });
  }
  return bad("nothing to do");
}

/** { endpoint }: this browser turned notifications off. */
export async function DELETE(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (!validEndpoint(b.endpoint)) return bad("bad endpoint");
  await pg()`DELETE FROM push_subs WHERE endpoint = ${b.endpoint}`;
  return Response.json({ ok: true });
}
