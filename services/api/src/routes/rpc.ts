import { allow } from "@backtake/db";
import { DEFAULT_RPC } from "@backtake/shared";
import { bad, clientIp } from "../lib/http";

// The browser talks to Solana through here, so the RPC provider's key stays on the server. Only
// the calls the app makes are forwarded, and each IP gets a budget, so the endpoint is not a
// free relay for our provider quota.
const ALLOWED = new Set([
  "getAccountInfo", "getMultipleAccounts", "getBalance", "getTokenAccountBalance", "getTokenAccountsByOwner",
  "getLatestBlockhash", "getSignatureStatuses", "getSignaturesForAddress", "getTransaction", "getSlot",
  "getBlockHeight", "getMinimumBalanceForRentExemption", "getFeeForMessage", "getEpochInfo", "getVersion",
  "getGenesisHash", "sendTransaction", "simulateTransaction", "isBlockhashValid", "getRecentPrioritizationFees",
  "getProgramAccounts", "getAddressLookupTable",
]);

export async function POST(req: Request) {
  if (!(await allow(`rpc:${clientIp(req)}`, 600, 60))) return bad("too many requests", 429);
  const body = await req.text();
  let calls: { method?: string }[];
  try {
    const parsed = JSON.parse(body);
    calls = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return bad("bad JSON-RPC body");
  }
  if (!calls.length || calls.length > 20 || !calls.every((c) => ALLOWED.has(c?.method ?? ""))) return bad("method not allowed", 403);
  const res = await fetch(process.env.RPC_URL ?? DEFAULT_RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
  return new Response(res.body, { status: res.status, headers: { "content-type": "application/json" } });
}
