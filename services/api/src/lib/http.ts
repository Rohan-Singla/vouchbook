import { PublicKey } from "@solana/web3.js";

/** Small helpers for plain Web Request handlers. */
export const query = (req: Request) => new URL(req.url).searchParams;

export function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k !== name) continue;
    try {
      return decodeURIComponent(v.join("="));
    } catch {
      return undefined; // a malformed cookie is "not logged in", not a server error
    }
  }
  return undefined;
}

export const bad = (error: string, status = 400) => Response.json({ error }, { status });

/** Set by the server entry (index.ts) on every request; any value a client sends is replaced. */
export const IP_HEADER = "x-vouch-client-ip";

/** The caller's IP as the server entry worked it out (see clientIpOf in index.ts). */
export const clientIp = (req: Request): string => req.headers.get(IP_HEADER) ?? "unknown";

/** The keeper and local tools on this machine: exempt from rate limits and the admin lockout. */
export const isLoopback = (ip: string) => ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";

/** `s` as a canonical base58 wallet address, or null when it is not one. */
export function walletAddress(s: unknown): string | null {
  try {
    return new PublicKey(String(s ?? "")).toBase58();
  } catch {
    return null;
  }
}
