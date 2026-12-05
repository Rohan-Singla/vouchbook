import "server-only";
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
  let chain: Promise<unknown> = Promise.resolve();
  const locked = <R>(fn: () => Promise<R>): Promise<R> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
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
        const tmp = `${file}.${process.pid}.tmp`;
        await writeFile(tmp, JSON.stringify(v, null, 2));
        await rename(tmp, file);
        return v;
      }),
  };
}

/** Per-IP sliding-window limit kept in memory. Returns false when the caller is over it. */
export function rateLimiter(max: number, windowSecs: number) {
  const hits = new Map<string, number[]>();
  return (ip: string) => {
    const now = Date.now() / 1000;
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowSecs);
    if (recent.length >= max) return false;
    hits.set(ip, [...recent, now]);
    return true;
  };
}
