import { cookie } from "./http";
import { PrivyClient } from "@privy-io/node";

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
const xHandleOf = (user: PrivyUser) => {
  const x = user.linked_accounts.find((a) => a.type === "twitter_oauth");
  return x && "username" in x ? (x.username ?? null) : null;
};

/**
 * The X handle the request is logged in as, through Privy's X login, or null. Uses the identity
 * token (header, else Privy's cookie) when there is one: it carries the user, so no API call.
 * Privy only issues identity tokens when the app enables them, so the access token (always
 * present when signed in) is verified next, and the user fetched by id. An invalid or missing
 * token is simply "not logged in", never an error.
 */
export async function verifiedXHandle(req: Request): Promise<string | null> {
  const c = privy();
  if (!c) return null;
  const idToken = req.headers.get("privy-id-token") ?? cookie(req, "privy-id-token");
  if (idToken) {
    try {
      return xHandleOf(await c.users().get({ id_token: idToken }));
    } catch {
      // fall through to the access token
    }
  }
  const accessToken = req.headers.get("privy-access-token") ?? cookie(req, "privy-token");
  if (!accessToken) return null;
  try {
    const { user_id } = await c.utils().auth().verifyAccessToken(accessToken);
    return xHandleOf(await c.users()._get(user_id));
  } catch (e) {
    console.error(`privy access token rejected: ${(e as Error).message}`);
    return null;
  }
}
