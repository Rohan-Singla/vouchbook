import { redis } from "./index";

/** How long a cache read or a rate-limit check may wait on Valkey before falling back. */
const VALKEY_DEADLINE_MS = 250;

/** `p`, or a rejection after `ms`: Bun's client queues commands while Valkey is down. */
export function withDeadline<T>(p: Promise<T>, ms = VALKEY_DEADLINE_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("valkey deadline")), ms)))]).finally(() =>
    clearTimeout(timer),
  );
}

/**
 * Read-through cache in Valkey: returns the cached JSON for `key`, else runs `load`, stores it for
 * `ttlSecs` and returns it. A Valkey outage falls through to `load`, never fails the request.
 */
export async function cached<T>(key: string, ttlSecs: number, load: () => Promise<T>): Promise<T> {
  try {
    const hit = await withDeadline(redis().get(key));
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
export async function allow(key: string, max: number, windowSecs: number, cost = 1): Promise<boolean> {
  try {
    const bucket = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSecs)}`;
    const n = await withDeadline(redis().incrby(bucket, cost));
    if (n === cost) await withDeadline(redis().expire(bucket, windowSecs));
    return n <= max;
  } catch {
    return true;
  }
}
