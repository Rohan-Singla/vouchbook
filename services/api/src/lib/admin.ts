import { allow, pg } from "@backtake/db";
import { clientIp } from "./http";
import { authorised } from "./submissions";
import { verifiedX } from "./x-auth";

/** X accounts allowed into /admin, from ADMIN_X_HANDLES (comma separated, without the @). */
const adminHandles = () =>
  new Set(
    (process.env.ADMIN_X_HANDLES ?? "")
      .split(",")
      .map((h) => h.trim().replace(/^@/, "").toLowerCase())
      .filter(Boolean),
  );

/** X numeric user ids allowed into /admin, from ADMIN_X_IDS. Ids never change hands; handles can. */
const adminIds = () =>
  new Set(
    (process.env.ADMIN_X_IDS ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
  );

/**
 * Who is reviewing: "@handle" for an allowlisted X login, "token" for REVIEW_TOKEN, or null.
 * With ADMIN_X_IDS set, X logins are matched by id and the handle list is ignored. The token
 * stays as the fallback (and is what the keeper uses).
 */
export async function reviewer(req: Request): Promise<string | null> {
  const x = await verifiedX(req);
  const ids = adminIds();
  if (x && (ids.size ? ids.has(x.id) : adminHandles().has(x.handle.toLowerCase()))) return `@${x.handle}`;
  const header = req.headers.get("authorization");
  if (!header) return null;
  // Guessing the review token: after TOKEN_FAILS wrong tries an address is locked out for the
  // window, even with the right token. Every try is counted before the token is compared, so a
  // burst of parallel guesses cannot all slip past the check; a right token hands its count back.
  // Loopback is the keeper on this machine; it is never locked out by someone else's guesses.
  const ip = clientIp(req);
  const local = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
  const key = `adminfail:${ip}`;
  if (local) return authorised(header) ? "token" : null;
  if (!(await allow(key, TOKEN_FAILS, TOKEN_LOCK_SECS))) return null;
  if (!authorised(header)) return null;
  await allow(key, TOKEN_FAILS, TOKEN_LOCK_SECS, -1);
  return "token";
}
const TOKEN_FAILS = 10;
const TOKEN_LOCK_SECS = 900;

// The keeper writes this heartbeat every tick; the admin dashboard shows it.
export async function keeperSeenAt(): Promise<number | null> {
  const [row] = await pg()`SELECT seen_at FROM keeper_heartbeat WHERE id = 1`;
  return row ? Math.floor(new Date(row.seen_at).getTime() / 1000) : null;
}
