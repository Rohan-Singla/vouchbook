// Response shapes shared by services/api and apps/web.

export interface Major {
  id: string;
  symbol: string;
  name: string;
  image: string;
  priceUsd: number;
  change24h: number | null;
  marketCap: number;
  /** Hourly prices over the last 7 days. */
  spark: number[];
}

export interface Article {
  title: string;
  url: string;
  image: string | null;
  author: string;
  postedAt: string;
  type: "news" | "guide";
  source: string;
  coins: string[];
}

/** A trader who chose to show their X handle on their trades (GET /api/trader-names, keyed by wallet). */
export interface TraderName {
  handle: string;
  avatar: string | null;
}

/**
 * What a browser wallet signs to prove it belongs to the signed-in X account before its trades show
 * the handle. The API rebuilds it from the request and accepts it for 10 minutes after `ts`.
 */
export const traderNameMessage = (handle: string, wallet: string, ts: number) =>
  `Vouchbook: show @${handle} on trades from ${wallet}. Signed at ${ts}. This costs nothing and sends no transaction.`;

/** What an in-app notification is about; the bell picks its mark from this. */
export type NoteKind = "received" | "resolved" | "live" | "voided" | "tailed" | "you-tailed" | "follow-bet" | "against";

/** One row of GET /api/notifications. */
export interface Note {
  id: number;
  kind: NoteKind;
  title: string;
  body: string;
  url: string;
  actor: string | null;
  takeId: number | null;
  ts: number;
  read: boolean;
}

/** What a browser wallet signs to comment and like without an X login; good for an hour. */
export const commentAuthMessage = (wallet: string, ts: number) =>
  `Vouchbook: comment as ${wallet}\nTime: ${ts}\nThis costs nothing and sends no transaction.`;
