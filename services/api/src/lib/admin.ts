import { pg } from "@backtake/db";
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
  if (authorised(req.headers.get("authorization"))) return "token";
  return null;
}

// The keeper writes this heartbeat every tick; the admin dashboard shows it.
export async function keeperSeenAt(): Promise<number | null> {
  const [row] = await pg()`SELECT seen_at FROM keeper_heartbeat WHERE id = 1`;
  return row ? Math.floor(new Date(row.seen_at).getTime() / 1000) : null;
}
