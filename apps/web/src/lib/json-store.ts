import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// Every store lives next to the submissions file, so one persistent disk (a Railway volume) holds all.
const DIR = dirname(process.env.SUBMISSIONS_FILE ?? resolve(process.cwd(), "data/submissions.json"));

/**
 * A small JSON file with serialised read-modify-write inside this process. Enough for a devnet
 * app run as one instance; writes go through a temp file and a rename so a crash never leaves
 * half a file.
 */
export function jsonStore<T>(name: string, empty: () => T) {
  const file = resolve(DIR, name);
  // Route handlers can each get their own copy of this module, so the lock lives on globalThis,
  // one per file, and every route writing the same file queues behind the same chain.
  const g = globalThis as { __jsonLocks?: Map<string, Promise<unknown>> };
  const chains = (g.__jsonLocks ??= new Map());
  const locked = <R>(fn: () => Promise<R>): Promise<R> => {
    const next = (chains.get(file) ?? Promise.resolve()).then(fn, fn);
    chains.set(file, next.catch(() => undefined));
    return next;
  };
  const load = async (): Promise<T> => {
    try {
      return JSON.parse(await readFile(file, "utf8")) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return empty();
      throw e;
    }
  };
  return {
    read: () => locked(load),
    update: (fn: (v: T) => void) =>
      locked(async () => {
        const v = await load();
        fn(v);
        await mkdir(dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
        await writeFile(tmp, JSON.stringify(v, null, 2));
        await rename(tmp, file);
        return v;
      }),
  };
}

/** Per-key sliding-window limit kept in memory. Returns false when the caller is over it. */
export function rateLimiter(max: number, windowSecs: number) {
  const hits = new Map<string, number[]>();
  let swept = 0;
  return (key: string) => {
    const now = Date.now() / 1000;
    // Forget keys with no recent hits, so the map cannot grow without bound.
    if (now - swept > windowSecs) {
      swept = now;
      for (const [k, ts] of hits) if (!ts.some((t) => now - t < windowSecs)) hits.delete(k);
    }
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowSecs);
    if (recent.length >= max) return false;
    hits.set(key, [...recent, now]);
    return true;
  };
}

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
