/** Small helpers for plain Web Request handlers. */
export const query = (req: Request) => new URL(req.url).searchParams;

export function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export const bad = (error: string, status = 400) => Response.json({ error }, { status });

/**
 * The caller's IP as our hosting proxy saw it: X-Real-IP when the proxy sets it, otherwise the
 * last X-Forwarded-For entry, which the nearest proxy appends. Earlier entries come from the
 * client and can be anything. Which header the deployed host sets is not yet confirmed.
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "local";
}
