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
  /** The comment this replies to. Replies are one level deep: a reply to a reply joins the same thread. */
  parentId?: string;
  /** Who the reply is addressed to, shown as "@handle" before the text. */
  replyTo?: string;
  /** X handles that liked it. */
  likes?: string[];
  /** Set when an admin removed it; kept for the record, never served. */
  removedBy?: string;
}

export const commentStore = jsonStore<Comment[]>("comments.json", () => []);
