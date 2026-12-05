import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { basename } from "node:path";
import type { MarketKind } from "@backtake/shared";
import { jsonStore } from "./json-store";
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

// One JSON file next to the other stores (SUBMISSIONS_FILE sets the directory and name), written
// through jsonStore so every route shares one lock for it.
const store = jsonStore<Submission[]>(basename(process.env.SUBMISSIONS_FILE ?? "submissions.json"), () => []);

export const listSubmissions = () => store.read();

export async function addSubmission(s: Omit<Submission, "id" | "createdAt" | "status">) {
  let out: Submission | null = null;
  await store.update((all) => {
    const existing = all.find((x) => x.post === s.post && (x.status === "pending" || x.status === "approved" || x.status === "listed"));
    if (existing) {
      // The creator, logged in with X, claims a call someone else already listed or submitted.
      if (s.byCreator && !existing.byCreator) {
        existing.byCreator = true;
        existing.submittedBy = s.submittedBy;
        out = existing;
        return;
      }
      throw new Error("this post already has a market or a submission under review");
    }
    out = { ...s, id: randomBytes(6).toString("hex"), createdAt: Math.floor(Date.now() / 1000), status: "pending" };
    all.push(out);
  });
  return out!;
}

export async function updateSubmission(id: string, from: SubmissionStatus[], patch: Partial<Submission>) {
  let out: Submission | null = null;
  await store.update((all) => {
    const row = all.find((x) => x.id === id);
    if (!row) throw new Error("no such submission");
    if (!from.includes(row.status)) throw new Error(`submission is ${row.status}`);
    Object.assign(row, patch);
    out = row;
  });
  return out!;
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
