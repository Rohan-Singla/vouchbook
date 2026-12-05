import "server-only";
import { jsonStore } from "./json-store";

export interface Comment {
  id: string;
  takeId: number;
  at: number;
  /** X handle, verified through Privy when the comment was posted. */
  handle: string;
  avatar: string | null;
  text: string;
  /** Set when an admin removed it; kept for the record, never served. */
  removedBy?: string;
}

export const commentStore = jsonStore<Comment[]>("comments.json", () => []);
