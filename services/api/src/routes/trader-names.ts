import { createPublicKey, verify } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { allow, cached, pg, redis, withDeadline } from "@backtake/db";
import { traderNameMessage, type TraderName } from "@backtake/shared";
import { bad, clientIp } from "../lib/http";
import { verifiedX } from "../lib/x-auth";

const CACHE_KEY = "api:trader-names";
/** How long a signed opt-in message stays usable. */
const MESSAGE_TTL_SECS = 600;

/** Public: every opted-in wallet and the handle it shows, { names: { [wallet]: TraderName } }. */
export async function GET() {
  const names = await cached(CACHE_KEY, 10, async () => {
    const rows = await pg()`SELECT wallet, x_handle, avatar FROM trader_names`;
    return Object.fromEntries(rows.map((r: any) => [r.wallet, { handle: r.x_handle, avatar: r.avatar } satisfies TraderName]));
  });
  return Response.json({ names }, { headers: { "cache-control": "no-store" } });
}

/** True when `signature` (base64) is `wallet`'s ed25519 signature of `message`. */
function signedBy(wallet: PublicKey, message: string, signature: string): boolean {
  try {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(wallet.toBytes()).toString("base64url") }, format: "jwk" });
    return verify(null, Buffer.from(message), key, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

/**
 * Signed in with X: { wallet, show } turns the handle on or off for that wallet's trades. Turning it
 * on needs proof the wallet is the caller's: either it is their Privy embedded wallet, or { ts,
 * signature } signs traderNameMessage(handle, wallet, ts) with it. Only the X account that turned a
 * wallet's handle on can turn it off.
 */
export async function POST(req: Request) {
  const me = await verifiedX(req);
  if (!me) return bad("sign in with X first", 401);
  if (!(await allow(`names:${clientIp(req)}`, 20, 3600))) return bad("too many changes; try again later", 429);
  const b = (await req.json().catch(() => ({}))) as { wallet?: string; show?: boolean; ts?: number; signature?: string };
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(b.wallet ?? "");
  } catch {
    return bad("bad wallet address");
  }
  const address = wallet.toBase58();
  if (b.show) {
    const own = me.wallets?.includes(address) ?? false;
    if (!own) {
      const ts = Number(b.ts);
      if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MESSAGE_TTL_SECS) return bad("the signed message is too old; try again");
      if (!signedBy(wallet, traderNameMessage(me.handle, address, ts), b.signature ?? "")) return bad("the wallet signature does not match", 403);
    }
    await pg()`INSERT INTO trader_names (wallet, x_handle, x_id, avatar) VALUES (${address}, ${me.handle}, ${me.id}, ${me.avatar ?? null})
      ON CONFLICT (wallet) DO UPDATE SET x_handle = EXCLUDED.x_handle, x_id = EXCLUDED.x_id, avatar = EXCLUDED.avatar`;
  } else {
    await pg()`DELETE FROM trader_names WHERE wallet = ${address} AND x_id = ${me.id}`;
  }
  // Seen everywhere within a few seconds; the cache would otherwise hold the old map for 10.
  await withDeadline(redis().del(CACHE_KEY)).catch(() => {});
  return Response.json({ ok: true, shown: !!b.show });
}
