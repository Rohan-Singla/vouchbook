import "server-only";
import type { NextRequest } from "next/server";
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
export async function reviewer(req: NextRequest): Promise<string | null> {
  const handle = await verifiedXHandle(req);
  if (handle && adminHandles().has(handle.toLowerCase())) return `@${handle}`;
  if (authorised(req.headers.get("authorization"))) return "token";
  return null;
}

// The keeper polls the queue every tick; the last poll is the dashboard's heartbeat. Kept on
// globalThis so every route bundle in this process sees the same value.
const g = globalThis as { __keeperSeenAt?: number };
export const markKeeperSeen = () => {
  g.__keeperSeenAt = Math.floor(Date.now() / 1000);
};
export const keeperSeenAt = () => g.__keeperSeenAt ?? null;
