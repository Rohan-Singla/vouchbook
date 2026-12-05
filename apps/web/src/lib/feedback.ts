import "server-only";
import { jsonStore } from "./json-store";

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

export const feedbackStore = jsonStore<Feedback[]>("feedback.json", () => []);
