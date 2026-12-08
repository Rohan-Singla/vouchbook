import { addNotes, allow, chQuery, pg, tailNotes } from "@backtake/db";
import type { Note } from "@backtake/shared";
import { bad, clientIp, query, walletAddress as address } from "../lib/http";

/** How many notifications the bell shows. */
const LIMIT = 40;

/** A wallet's latest notifications and how many are unread: { items: Note[], unread }. */
export async function GET(req: Request) {
  const wallet = address(query(req).get("wallet"));
  if (!wallet) return bad("bad wallet address");
  const rows = await pg()`SELECT id, kind, title, body, url, actor, take_id, extract(epoch FROM created_at)::bigint AS ts, read_at IS NOT NULL AS read
    FROM notifications WHERE wallet = ${wallet} ORDER BY created_at DESC, id DESC LIMIT ${LIMIT}`;
  const [{ n }] = await pg()`SELECT count(*)::int AS n FROM notifications WHERE wallet = ${wallet} AND read_at IS NULL`;
  const items: Note[] = rows.map((r: any) => ({
    id: Number(r.id),
    kind: r.kind,
    title: r.title,
    body: r.body,
    url: r.url,
    actor: r.actor,
    takeId: r.take_id === null ? null : Number(r.take_id),
    ts: Number(r.ts),
    read: r.read,
  }));
  return Response.json({ items, unread: n }, { headers: { "cache-control": "no-store" } });
}

/** Looks for the tailer's trade in the event store for a few seconds, then writes both tail notes. */
async function noteTail(sig: string, wallet: string, tailed: string) {
  for (let i = 0; i < 6; i++) {
    const [e] = await chQuery<{ id: string; take_id: number; usdc: number; action: string }>(
      `SELECT id, take_id, usdc, action FROM market_events FINAL
       WHERE signature = {sig:String} AND wallet = {wallet:String} AND kind IN ('order', 'buy') LIMIT 1`,
      { sig, wallet },
    );
    if (e) {
      const [m] = await pg()`SELECT creator_handle, asset FROM markets WHERE take_id = ${e.take_id}
        AND take_id NOT IN (SELECT take_id FROM hidden_markets)`;
      if (!m) return;
      const ev = { id: e.id, takeId: Number(e.take_id), usdc: Number(e.usdc), wallet };
      return addNotes(await tailNotes(ev, tailed, `@${m.creator_handle}'s ${m.asset} call`, e.action === "fade" ? "faded" : "backed"));
    }
    await Bun.sleep(1500);
  }
}

/**
 * { wallet, read: true, ids, oldest } marks the notes the bell showed read, and every note older than the oldest it listed. { wallet, tail: { sig, tailed } }
 * records that the trade in `sig` was placed from a Tail link of `tailed`'s bet; the notes go out
 * once the trade is confirmed as the wallet's own order or buy, never on the browser's word.
 */
export async function POST(req: Request) {
  if (!(await allow(`notes:${clientIp(req)}`, 120, 3600))) return bad("too many requests; try again later", 429);
  const b = (await req.json().catch(() => ({}))) as { wallet?: string; read?: boolean; ids?: number[]; oldest?: number; tail?: { sig?: string; tailed?: string } };
  const wallet = address(b.wallet);
  if (!wallet) return bad("bad wallet address");
  if (b.read) {
    // Exactly the notes the bell showed: one that landed since, whatever its id, stays unread.
    const ids = (Array.isArray(b.ids) ? b.ids : []).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 200);
    // The bell lists the newest few; anything older than the oldest one it listed was waiting
    // below the fold and is read along with it, so the count can reach zero.
    const oldest = Number.isSafeInteger(b.oldest) && Number(b.oldest) > 0 ? Number(b.oldest) : 0;
    // Bound as one Postgres array literal: Bun's driver does not send a JS array as an array.
    await pg()`UPDATE notifications SET read_at = now() WHERE wallet = ${wallet} AND read_at IS NULL
      AND (id = ANY(${`{${ids.join(",")}}`}::bigint[])
        OR created_at <= (SELECT created_at FROM notifications WHERE id = ${oldest} AND wallet = ${wallet}))`;
    return Response.json({ ok: true });
  }
  if (b.tail) {
    const tailed = address(b.tail.tailed);
    const sig = String(b.tail.sig ?? "");
    if (!tailed || tailed === wallet || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) return bad("bad tail");
    const rows = await pg()`INSERT INTO tails (sig, wallet, tailed) VALUES (${sig}, ${wallet}, ${tailed}) ON CONFLICT DO NOTHING RETURNING sig`;
    if (rows.length) noteTail(sig, wallet, tailed).catch((e) => console.error("tail note failed:", (e as Error).message));
    return Response.json({ ok: true });
  }
  return bad("nothing to do");
}
