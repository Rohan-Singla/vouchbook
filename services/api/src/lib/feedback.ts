import { pg } from "@backtake/db";

export interface Feedback {
  id: string;
  at: number;
  kind: "bug" | "idea" | "market" | "other";
  message: string;
  /** Optional way to reply: an email or an X handle the sender typed. */
  contact: string;
  /** The X account they were logged in as (verified through Privy), if any. */
  xHandle: string | null;
  page: string;
  done?: boolean;
}

export const addFeedback = (f: Omit<Feedback, "at" | "done">) =>
  pg()`INSERT INTO feedback (id, kind, message, contact, x_handle, page) VALUES (${f.id}, ${f.kind}, ${f.message}, ${f.contact}, ${f.xHandle}, ${f.page})`;

export async function listFeedback(): Promise<Feedback[]> {
  const rows = await pg()`SELECT * FROM feedback ORDER BY created_at DESC`;
  return rows.map((r: any) => ({
    id: r.id,
    at: Math.floor(new Date(r.created_at).getTime() / 1000),
    kind: r.kind,
    message: r.message,
    contact: r.contact,
    xHandle: r.x_handle,
    page: r.page,
    done: r.done,
  }));
}

export const markFeedback = (id: string, done: boolean) => pg()`UPDATE feedback SET done = ${done} WHERE id = ${id}`;
