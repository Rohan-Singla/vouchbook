import { redis } from "./index";

/**
 * Read-through cache in Valkey: returns the cached JSON for `key`, else runs `load`, stores it for
 * `ttlSecs` and returns it. A Valkey outage falls through to `load`, never fails the request.
 */
export async function cached<T>(key: string, ttlSecs: number, load: () => Promise<T>): Promise<T> {
  try {
    const hit = await redis().get(key);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch {
    return load();
  }
  const value = await load();
  redis()
    .set(key, JSON.stringify(value), "EX", ttlSecs)
    .catch(() => {});
  return value;
}

/**
 * Fixed-window rate limit shared by every API instance: at most `max` hits per `windowSecs` for
 * `key`, a hit costing `cost`. Returns true when this hit is allowed. Fails open if Valkey is down.
 */
/** How long a rate-limit check may wait on Valkey before letting the request through. */
const LIMIT_TIMEOUT_MS = 250;

export async function allow(key: string, max: number, windowSecs: number, cost = 1): Promise<boolean> {
  try {
    const bucket = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSecs)}`;
    // The client queues commands while Valkey is down; without a deadline every request would
    // wait out the reconnects instead of failing open.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const n = await Promise.race([
      redis().incrby(bucket, cost),
      new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("limiter timeout")), LIMIT_TIMEOUT_MS))),
    ]).finally(() => clearTimeout(timer));
    if (n === cost) await redis().expire(bucket, windowSecs);
    return n <= max;
  } catch {
    return true;
  }
}
