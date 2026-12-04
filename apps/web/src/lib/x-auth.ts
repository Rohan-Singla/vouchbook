import "server-only";
import type { NextRequest } from "next/server";
import { PrivyClient } from "@privy-io/node";

let client: PrivyClient | null | undefined;
function privy(): PrivyClient | null {
  if (client === undefined) {
    const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
    const appSecret = process.env.PRIVY_APP_SECRET;
    client = appId && appSecret ? new PrivyClient({ appId, appSecret }) : null;
  }
  return client;
}

/** True when Privy is configured, so creating a market requires an X login. */
export const xLoginRequired = () => privy() !== null;

/**
 * The X handle the request is logged in as, through Privy's X login, or null. Reads the identity
 * token (header, else Privy's cookie) and verifies its signature; an invalid or missing token is
 * simply "not logged in", never an error.
 */
export async function verifiedXHandle(req: NextRequest): Promise<string | null> {
  const c = privy();
  if (!c) return null;
  const token = req.headers.get("privy-id-token") ?? req.cookies.get("privy-id-token")?.value;
  if (!token) return null;
  try {
    const user = await c.users().get({ id_token: token });
    const x = user.linked_accounts.find((a) => a.type === "twitter_oauth");
    return x && "username" in x ? (x.username ?? null) : null;
  } catch {
    return null;
  }
}
