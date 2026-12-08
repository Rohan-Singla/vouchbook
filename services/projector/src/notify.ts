/**
 * Browser push for what happened on chain: a market you hold resolved, someone bet against your
 * side, or a trader you follow placed a bet. Best effort: a failed push is logged and dropped, and
 * a subscription the push service reports gone (404, 410) is deleted.
 */
import webpush from "web-push";
import { pg, redis, withDeadline } from "@backtake/db";
import type { ChainEvent } from "@backtake/shared";

const PUBLIC = process.env.VAPID_PUBLIC_KEY;
const PRIVATE = process.env.VAPID_PRIVATE_KEY;
if (PUBLIC && PRIVATE) webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:hello@vouchbook.space", PUBLIC, PRIVATE);

/** Events older than this are a replay or a backfill, not news. */
const FRESH_SECS = 600;
/** "Someone bet against you" at most once per market per browser in this window. */
const AGAINST_EVERY_SECS = 1800;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), "push:", ...a);

interface Sub {
  endpoint: string;
  p256dh: string;
  auth: string;
}
interface Note {
  title: string;
  body: string;
  url: string;
  tag: string;
}

async function send(subs: Sub[], note: Note) {
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(note), { TTL: 3600 });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await pg()`DELETE FROM push_subs WHERE endpoint = ${s.endpoint}`;
        else log(`send failed (${code ?? "network"}):`, (e as Error).message);
      }
    }),
  );
}

/** True the first time in `secs` for this key; Valkey being down means "send". */
async function once(key: string, secs: number) {
  try {
    return (await withDeadline(redis().send("SET", [key, "1", "EX", String(secs), "NX"]))) === "OK";
  } catch {
    return true;
  }
}

const money = (micro: number) => `${(micro / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} mUSDC`;

export async function notify(events: ChainEvent[]) {
  if (!PUBLIC || !PRIVATE) return;
  const now = Date.now() / 1000;
  for (const e of events) {
    if (now - e.ts > FRESH_SECS) continue;
    const [m] = await pg()`SELECT creator_handle, asset FROM markets WHERE take_id = ${e.takeId}
      AND take_id NOT IN (SELECT take_id FROM hidden_markets)`;
    if (!m) continue;
    const about = `@${m.creator_handle}'s ${m.asset} call (#${e.takeId})`;

    if (e.kind === "resolve" && e.side) {
      const subs = (await pg()`SELECT s.endpoint, s.p256dh, s.auth FROM push_subs s JOIN positions p ON p.wallet = s.wallet
        WHERE p.take_id = ${e.takeId} AND (p.premarket_yes > 0 OR p.premarket_no > 0 OR p.yes_shares > 0 OR p.no_shares > 0)`) as Sub[];
      if (subs.length)
        await send(subs, {
          title: `Resolved: ${e.side === "yes" ? "Yes" : "No"}`,
          body: `${about} is settled. If your side won, your winnings are ready to claim.`,
          url: `/take/${e.takeId}`,
          tag: `resolve-${e.takeId}`,
        });
      continue;
    }

    if ((e.kind !== "order" && e.kind !== "buy") || !e.wallet || !e.side || !e.action) continue;
    const [name] = await pg()`SELECT x_handle FROM trader_names WHERE wallet = ${e.wallet}`;
    const who = name ? `@${name.x_handle}` : `${e.wallet.slice(0, 4)}…${e.wallet.slice(-4)}`;
    const verb = e.action === "back" ? "backed" : "faded";

    // Followers of this trader.
    const followers = (await pg()`SELECT s.endpoint, s.p256dh, s.auth FROM push_subs s JOIN push_follows f ON f.endpoint = s.endpoint
      WHERE f.wallet = ${e.wallet} AND s.wallet IS DISTINCT FROM ${e.wallet}`) as Sub[];
    if (followers.length)
      await send(followers, {
        title: `${who} ${verb} ${m.asset}`,
        body: `${money(e.usdc)} on ${about}. Tail it?`,
        url: `/take/${e.takeId}?side=${e.action}&amt=${Math.max(1, Math.round(e.usdc / 1e6))}&tail=${e.wallet}`,
        tag: `follow-${e.id}`,
      });

    // Holders of the other side, once per market per half hour.
    // Only one-sided holders: a hedger is on both sides and against nobody.
    const other = (await (e.side === "yes"
      ? pg()`SELECT s.endpoint, s.p256dh, s.auth FROM push_subs s JOIN positions p ON p.wallet = s.wallet
          WHERE p.take_id = ${e.takeId} AND s.wallet <> ${e.wallet}
            AND (p.premarket_no > 0 OR p.no_shares > 0) AND p.premarket_yes = 0 AND p.yes_shares = 0`
      : pg()`SELECT s.endpoint, s.p256dh, s.auth FROM push_subs s JOIN positions p ON p.wallet = s.wallet
          WHERE p.take_id = ${e.takeId} AND s.wallet <> ${e.wallet}
            AND (p.premarket_yes > 0 OR p.yes_shares > 0) AND p.premarket_no = 0 AND p.no_shares = 0`)) as Sub[];
    const due: Sub[] = [];
    for (const s of other) if (await once(`push:against:${e.takeId}:${s.endpoint}`, AGAINST_EVERY_SECS)) due.push(s);
    if (due.length)
      await send(due, {
        title: "Someone just bet against you",
        body: `${who} put ${money(e.usdc)} on the other side of ${about}.`,
        url: `/take/${e.takeId}`,
        tag: `against-${e.takeId}`,
      });
  }
}
