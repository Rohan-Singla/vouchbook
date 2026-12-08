import { allow } from "@backtake/db";
import { DEFAULT_RPC, PM_AMM_PROGRAM_ID } from "@backtake/shared";
import { bad, clientIp, walletAddress } from "../lib/http";

// The browser talks to Solana through here, so the RPC provider's key stays on the server. Only
// the calls the app makes are forwarded, and each IP gets a budget, so the endpoint is not a
// free relay for our provider quota.
const ALLOWED = new Set([
  "getAccountInfo", "getMultipleAccounts", "getBalance", "getTokenAccountBalance", "getTokenAccountsByOwner",
  "getLatestBlockhash", "getSignatureStatuses", "getSlot", "getBlockHeight", "getMinimumBalanceForRentExemption",
  "getFeeForMessage", "getEpochInfo", "getVersion", "getGenesisHash", "sendTransaction", "simulateTransaction",
  "isBlockhashValid", "getRecentPrioritizationFees", "getAddressLookupTable",
  // One transaction by signature: wallets and Anchor read it to report why a sent transaction failed.
  "getTransaction",
  // Only as scanAllowed permits.
  "getProgramAccounts",
]);

/**
 * getProgramAccounts is heavy, so only the one scan the app makes passes: one market's bet
 * positions, which is pm-AMM accounts with a single memcmp of a 32-byte key at offset 8 (the bet
 * vault, right after the account discriminator). Anything broader is a dump of the program.
 */
const PM_AMM = PM_AMM_PROGRAM_ID.toBase58();
const scanAllowed = (c: { method?: string; params?: unknown }) => {
  if (c.method !== "getProgramAccounts") return true;
  const [program, opts] = Array.isArray(c.params) ? c.params : [];
  const filters = (opts as { filters?: { memcmp?: { offset?: unknown; bytes?: unknown; encoding?: unknown } }[] } | undefined)?.filters;
  if (program !== PM_AMM || !Array.isArray(filters) || filters.length !== 1) return false;
  const m = filters[0]?.memcmp;
  return !!m && m.offset === 8 && (m.encoding === undefined || m.encoding === "base58") && walletAddress(m.bytes) === m.bytes;
};

/** 20 calls with a signed transaction each fit easily; anything bigger is not from the app. */
const MAX_BODY = 64 * 1024;

export async function POST(req: Request) {
  // Charge the first call before reading the body, so malformed or refused requests use budget too.
  const ip = clientIp(req);
  if (!(await allow(`rpc:${ip}`, 600, 60))) return bad("too many requests", 429);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return bad("body too large", 413);
  const body = await req.text();
  if (body.length > MAX_BODY) return bad("body too large", 413);
  let calls: { method?: string; params?: unknown }[];
  try {
    const parsed = JSON.parse(body);
    calls = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return bad("bad JSON-RPC body");
  }
  if (!calls.length || calls.length > 20 || !calls.every((c) => ALLOWED.has(c?.method ?? "") && scanAllowed(c))) return bad("method not allowed", 403);
  // The budget is per call, so a batch of 20 costs 20 (one was charged above).
  if (calls.length > 1 && !(await allow(`rpc:${ip}`, 600, 60, calls.length - 1))) return bad("too many requests", 429);
  const res = await fetch(process.env.RPC_URL ?? DEFAULT_RPC, { method: "POST", headers: { "content-type": "application/json" }, body });
  return new Response(res.body, { status: res.status, headers: { "content-type": "application/json" } });
}
