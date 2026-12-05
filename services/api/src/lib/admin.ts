import { pg } from "@backtake/db";
import { authorised } from "./submissions";
import { verifiedXHandle } from "./x-auth";

/** X accounts allowed into /admin, from ADMIN_X_HANDLES (comma separated, without the @). */
const adminHandles = () =>
  new Set(
    (process.env.ADMIN_X_HANDLES ?? "")
      .split(",")
      .map((h) => h.trim().replace(/^@/, "").toLowerCase())
      .filter(Boolean),
  );

/**
 * Who is reviewing: "@handle" for an allowlisted X login, "token" for REVIEW_TOKEN, or null.
 * The token stays as the fallback (and is what the keeper uses).
 */
export async function reviewer(req: Request): Promise<string | null> {
  const handle = await verifiedXHandle(req);
  if (handle && adminHandles().has(handle.toLowerCase())) return `@${handle}`;
  if (authorised(req.headers.get("authorization"))) return "token";
  return null;
}

// The keeper polls the queue every tick; the last poll is the dashboard's heartbeat.
export const markKeeperSeen = () =>
  pg()`INSERT INTO keeper_heartbeat (id, seen_at) VALUES (1, now()) ON CONFLICT (id) DO UPDATE SET seen_at = now()`;
export async function keeperSeenAt(): Promise<number | null> {
  const [row] = await pg()`SELECT seen_at FROM keeper_heartbeat WHERE id = 1`;
  return row ? Math.floor(new Date(row.seen_at).getTime() / 1000) : null;
}
