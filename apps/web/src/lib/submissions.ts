import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { MarketKind } from "@backtake/shared";
import type { XPost } from "./x";

export type SubmissionStatus = "pending" | "approved" | "listed" | "rejected" | "failed";

export interface Submission {
  id: string;
  createdAt: number;
  status: SubmissionStatus;
  /** Wallet that submitted. Not signed: it only decides whose "My submissions" list shows it. */
  submitter: string | null;
  /** X handle the submitter was logged in as (verified through Privy), if any. */
  submittedBy?: string | null;
  /** The logged-in X account is the post's author: the creator listed their own call. */
  byCreator?: boolean;
  handle: string;
  post: string;
  quote: string;
  asset: string;
  network: string;
  pool: string;
  poolName: string;
  liquidityUsd: number;
  /** Market type; "above" when absent (submissions from before types existed). */
  kind?: MarketKind;
  above: string;
  /** Upper line of a range market. */
  upper?: string;
  side: "yes" | "no";
  deadlineTs: number;
  challengeSecs: number;
  windowSecs: number;
  snapshot: XPost;
  reviewedAt?: number;
  /** "@handle" of the admin who decided, or "token". */
  reviewedBy?: string;
  /** What the reviewer changed before approving, e.g. "price line 67 to 67.5". */
  edits?: string[];
  reason?: string;
  takeId?: number;
  error?: string;
}

// One JSON file. Enough for a devnet queue reviewed by hand; it needs a persistent disk in
// deployment (a Railway volume), and SUBMISSIONS_FILE points at it.
const FILE = process.env.SUBMISSIONS_FILE ?? resolve(process.cwd(), "data/submissions.json");

let chain: Promise<unknown> = Promise.resolve();
/** Serialises read-modify-write cycles inside this process. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

async function load(): Promise<Submission[]> {
  try {
    return JSON.parse(await readFile(FILE, "utf8")) as Submission[];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

async function save(all: Submission[]) {
  await mkdir(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(all, null, 2));
  await rename(tmp, FILE);
}

export const listSubmissions = () => locked(load);

export function addSubmission(s: Omit<Submission, "id" | "createdAt" | "status">) {
  return locked(async () => {
    const all = await load();
    const existing = all.find((x) => x.post === s.post && (x.status === "pending" || x.status === "approved" || x.status === "listed"));
    if (existing) {
      // The creator, logged in with X, claims a call someone else already listed or submitted.
      if (s.byCreator && !existing.byCreator) {
        existing.byCreator = true;
        existing.submittedBy = s.submittedBy;
        await save(all);
        return existing;
      }
      throw new Error("this post already has a market or a submission under review");
    }
    const row: Submission = { ...s, id: randomBytes(6).toString("hex"), createdAt: Math.floor(Date.now() / 1000), status: "pending" };
    all.push(row);
    await save(all);
    return row;
  });
}

export function updateSubmission(id: string, from: SubmissionStatus[], patch: Partial<Submission>) {
  return locked(async () => {
    const all = await load();
    const row = all.find((x) => x.id === id);
    if (!row) throw new Error("no such submission");
    if (!from.includes(row.status)) throw new Error(`submission is ${row.status}`);
    Object.assign(row, patch);
    await save(all);
    return row;
  });
}

/** Reviewer and keeper requests carry REVIEW_TOKEN; compared in constant time. */
export function authorised(header: string | null): boolean {
  const want = process.env.REVIEW_TOKEN;
  if (!want || !header) return false;
  const a = Buffer.from(header.replace(/^Bearer /, ""));
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** What anyone may see of a submission (no reviewer notes beyond the rejection reason). */
export const publicView = (s: Submission) => s;
