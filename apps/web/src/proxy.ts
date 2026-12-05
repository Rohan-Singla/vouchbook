import { NextResponse, type NextRequest } from "next/server";

/**
 * The API rate-limits by caller IP, but /api and /rpc reach it through this app's rewrites, so it
 * would see this host's address for every visitor. This passes the visitor's IP along with a
 * secret shared with the API, which trusts the IP only when the secret matches. On Vercel,
 * x-forwarded-for is the visitor's public IP and Vercel overwrites any value the client sends.
 */
const SECRET = process.env.PROXY_SECRET;

export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.delete("x-client-ip");
  headers.delete("x-proxy-secret");
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (SECRET && ip) {
    headers.set("x-client-ip", ip);
    headers.set("x-proxy-secret", SECRET);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/api/:path*", "/rpc"] };
