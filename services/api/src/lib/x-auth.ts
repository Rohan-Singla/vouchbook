import { PrivyClient } from "@privy-io/node";
import { cached } from "@backtake/db";

let client: PrivyClient | null | undefined;
function privy(): PrivyClient | null {
  if (client === undefined) {
    const appId = process.env.PRIVY_APP_ID;
    const appSecret = process.env.PRIVY_APP_SECRET;
    client = appId && appSecret ? new PrivyClient({ appId, appSecret }) : null;
  }
  return client;
}

/** True when Privy is configured, so creating a market requires an X login. */
export const xLoginRequired = () => privy() !== null;

type PrivyUser = Awaited<ReturnType<ReturnType<PrivyClient["users"]>["get"]>>;
/** The signed-in X account: its handle, and its numeric id (stable across handle changes). */
export interface XAccount {
  handle: string;
  id: string;
  avatar?: string | null;
  /** Solana wallets Privy holds for this user (the embedded one): proven theirs without a signature. */
  wallets?: string[];
}
const xAccountOf = (user: PrivyUser): XAccount | null => {
  const x = user.linked_accounts.find((a) => a.type === "twitter_oauth");
  if (!x || !("username" in x) || !x.username) return null;
  const wallets = user.linked_accounts.flatMap((a) =>
    a.type === "wallet" && "chain_type" in a && a.chain_type === "solana" && "address" in a ? [a.address] : [],
  );
  return { handle: x.username, id: x.subject, avatar: "profile_picture_url" in x ? x.profile_picture_url : null, wallets };
};

let lastLogged = 0;

/**
 * The X account the request is signed in as, through Privy's X login, or null. Tokens are read
 * from headers only, never cookies: a custom header cannot be sent cross-site without a CORS
 * preflight, so a cookie can never act for the user on its own. The identity token carries the
 * user, so it needs no API call; Privy only issues it when the app enables it, so the access token
 * (always present when signed in) is verified next, and the user looked up by id (cached briefly,
 * so signed-in traffic does not become one Privy API call per request). An invalid or missing
 * token is simply "not signed in", never an error.
 */
export async function verifiedX(req: Request): Promise<XAccount | null> {
  const c = privy();
  if (!c) return null;
  const idToken = req.headers.get("privy-id-token");
  if (idToken) {
    try {
      const x = xAccountOf(await c.users().get({ id_token: idToken }));
      if (x) return x;
    } catch {
      // fall through to the access token
    }
  }
  const accessToken = req.headers.get("privy-access-token");
  if (!accessToken) return null;
  let userId: string;
  try {
    userId = (await c.utils().auth().verifyAccessToken(accessToken)).user_id;
  } catch (e) {
    // Expired tokens from idle tabs are routine; log at most once a minute.
    if (Date.now() - lastLogged > 60_000) {
      lastLogged = Date.now();
      console.error(`privy access token rejected: ${(e as Error).message}`);
    }
    return null;
  }
  try {
    return await cached(`privy:x:${userId}`, 300, async () => xAccountOf(await c.users()._get(userId)));
  } catch (e) {
    // A valid token whose user Privy could not return (outage, rate limit): not the user's fault.
    console.error(`privy user lookup failed for a valid token: ${(e as Error).message}`);
    return null;
  }
}

/** The signed-in X handle, or null. */
export const verifiedXHandle = async (req: Request) => (await verifiedX(req))?.handle ?? null;
