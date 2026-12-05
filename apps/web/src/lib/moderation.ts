import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/**
 * Admin actions on listed markets. Hiding is ours alone: the market stays on chain and tradable,
 * it just leaves the listings. Cancelling is on-chain: the keeper (which holds the curator key)
 * closes the take as Cancelled, which the registry only allows during the pre-market, and every
 * pre-market order is refunded 1:1 once the pre-market ends without a launch.
 */
export interface Cancel {
  takeId: number;
  reason: string;
  requestedBy: string;
  requestedAt: number;
  status: "pending" | "done" | "failed";
  error?: string;
}

export interface Moderation {
  hidden: { takeId: number; reason: string; by: string; at: number }[];
  cancels: Cancel[];
}

// Next to the submissions file, so one persistent disk holds both.
const FILE = resolve(dirname(process.env.SUBMISSIONS_FILE ?? resolve(process.cwd(), "data/submissions.json")), "moderation.json");

let chain: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

async function load(): Promise<Moderation> {
  try {
    return JSON.parse(await readFile(FILE, "utf8")) as Moderation;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { hidden: [], cancels: [] };
    throw e;
  }
}

async function save(m: Moderation) {
  await mkdir(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(m, null, 2));
  await rename(tmp, FILE);
}

export const readModeration = () => locked(load);

export function moderate(fn: (m: Moderation) => void) {
  return locked(async () => {
    const m = await load();
    fn(m);
    await save(m);
    return m;
  });
}
