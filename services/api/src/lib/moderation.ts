import { pg } from "@backtake/db";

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
  /** Markets an admin pinned to the top of the listings, newest first. */
  featured: number[];
}

const secs = (d: Date | string) => Math.floor(new Date(d).getTime() / 1000);

export async function readModeration(): Promise<Moderation> {
  const [hidden, cancels, featured] = await Promise.all([
    pg()`SELECT * FROM hidden_markets ORDER BY hidden_at`,
    pg()`SELECT * FROM market_cancels ORDER BY requested_at`,
    pg()`SELECT take_id FROM featured_markets ORDER BY featured_at DESC`,
  ]);
  return {
    hidden: hidden.map((h: any) => ({ takeId: Number(h.take_id), reason: h.reason, by: h.hidden_by, at: secs(h.hidden_at) })),
    cancels: cancels.map((c: any) => ({
      takeId: Number(c.take_id),
      reason: c.reason,
      requestedBy: c.requested_by,
      requestedAt: secs(c.requested_at),
      status: c.status,
      ...(c.error ? { error: c.error } : {}),
    })),
    featured: featured.map((f: any) => Number(f.take_id)),
  };
}

export const hide = (takeId: number, reason: string, by: string) =>
  pg()`INSERT INTO hidden_markets (take_id, reason, hidden_by) VALUES (${takeId}, ${reason}, ${by})
       ON CONFLICT (take_id) DO UPDATE SET reason = EXCLUDED.reason, hidden_by = EXCLUDED.hidden_by, hidden_at = now()`;
export const unhide = (takeId: number) => pg()`DELETE FROM hidden_markets WHERE take_id = ${takeId}`;

export const feature = (takeId: number) =>
  pg()`INSERT INTO featured_markets (take_id) VALUES (${takeId}) ON CONFLICT (take_id) DO UPDATE SET featured_at = now()`;
export const unfeature = (takeId: number) => pg()`DELETE FROM featured_markets WHERE take_id = ${takeId}`;

/** Queues a cancel unless one is already pending or done for this market; a failed one may be retried. */
export const requestCancel = (takeId: number, reason: string, by: string) =>
  pg()`INSERT INTO market_cancels (take_id, reason, requested_by, status) VALUES (${takeId}, ${reason}, ${by}, 'pending')
       ON CONFLICT (take_id) DO UPDATE SET reason = EXCLUDED.reason, requested_by = EXCLUDED.requested_by,
         requested_at = now(), status = 'pending', error = NULL
       WHERE market_cancels.status = 'failed'`;

/** The keeper's answer to a pending cancel. */
export const finishCancel = (takeId: number, error?: string) =>
  pg()`UPDATE market_cancels SET status = ${error ? "failed" : "done"}, error = ${error ?? null}
       WHERE take_id = ${takeId} AND status = 'pending'`;
