import { allow, pg } from "@backtake/db";
import { clientIp, isLoopback } from "./http";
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
  return (await reviewerCheck(req)).who;
}

/**
 * reviewer(), plus whether a review token was sent and compared as wrong. A locked-out address
 * never gets as far as comparing, so `tokenRejected` stays false there: the browser drops its stored
 * token only on a real "wrong token", not on a lockout or an error.
 */
export async function reviewerCheck(req: Request): Promise<{ who: string | null; tokenRejected: boolean }> {
  const x = await verifiedX(req);
  const ids = adminIds();
  if (x && (ids.size ? ids.has(x.id) : adminHandles().has(x.handle.toLowerCase()))) return { who: `@${x.handle}`, tokenRejected: false };
  const header = req.headers.get("authorization");
  if (!header) return { who: null, tokenRejected: false };
  // Guessing the review token: after TOKEN_FAILS wrong tries an address is locked out for the
  // window, even with the right token. Every try is counted before the token is compared, so a
  // burst of parallel guesses cannot all slip past the check; a right token hands its count back.
  // Loopback is the keeper on this machine; it is never locked out by someone else's guesses.
  const ip = clientIp(req);
  const local = isLoopback(ip);
  const key = `adminfail:${ip}`;
  if (local) return authorised(header) ? { who: "token", tokenRejected: false } : { who: null, tokenRejected: true };
  if (!(await allow(key, TOKEN_FAILS, TOKEN_LOCK_SECS))) return { who: null, tokenRejected: false };
  if (!authorised(header)) return { who: null, tokenRejected: true };
  await allow(key, TOKEN_FAILS, TOKEN_LOCK_SECS, -1);
  return { who: "token", tokenRejected: false };
}
const TOKEN_FAILS = 10;
const TOKEN_LOCK_SECS = 900;

// The keeper writes this heartbeat every tick; the admin dashboard shows it.
export async function keeperSeenAt(): Promise<number | null> {
  const [row] = await pg()`SELECT seen_at FROM keeper_heartbeat WHERE id = 1`;
  return row ? Math.floor(new Date(row.seen_at).getTime() / 1000) : null;
}
