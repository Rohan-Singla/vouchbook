/**
 * In-app notifications for what happened on chain: mUSDC that reached your wallet, a market you
 * hold going live or resolving, someone betting against your side, a trader you follow placing a
 * bet, and tails (yours and of you). Stored per wallet; the bell in the header reads them.
 */
import { addNotes, money, nameOf, pg, redis, tailNotes, withDeadline, type NewNote } from "@backtake/db";
import { HOUSE_WALLET, type ChainEvent } from "@backtake/shared";

/** Events older than this are a replay or a backfill, not news. */
const FRESH_SECS = 600;
/** "Someone bet against you" at most once per market per wallet in this window. */
const AGAINST_EVERY_SECS = 1800;

/** True the first time in `secs` for this key; Valkey being down means "send". */
async function once(key: string, secs: number) {
  try {
    return (await withDeadline(redis().send("SET", [key, "1", "EX", String(secs), "NX"]))) === "OK";
  } catch {
    return true;
  }
}


const holders = (takeId: number) =>
  pg()`SELECT wallet FROM positions WHERE take_id = ${takeId} AND wallet <> ${HOUSE_WALLET}
    AND (premarket_yes > 0 OR premarket_no > 0 OR yes_shares > 0 OR no_shares > 0)` as Promise<{ wallet: string }[]>;

/** What reaching your wallet looks like, by event kind. */
const RECEIVED: Partial<Record<ChainEvent["kind"], string>> = {
  claim: "Winnings claimed",
  refund: "Refund received",
  sell: "Shares sold",
  redeem: "Pairs redeemed",
};

export async function notify(events: ChainEvent[]) {
  // Throttle keys taken in this run; given back if the notes never get written, so a failed batch
  // does not silence the next bet against that wallet for half an hour.
  const taken: string[] = [];
  try {
    await collect(events, taken);
  } catch (err) {
    await Promise.all(taken.map((k) => withDeadline(redis().del(k)).catch(() => {})));
    throw err;
  }
}

async function collect(events: ChainEvent[], taken: string[]) {
  const now = Date.now() / 1000;
  const notes: NewNote[] = [];
  for (const e of events) {
    // The house's seed orders and payouts are plumbing, not news for anyone.
    if (now - e.ts > FRESH_SECS || e.wallet === HOUSE_WALLET) continue;
    const [m] = await pg()`SELECT creator_handle, asset FROM markets WHERE take_id = ${e.takeId}
      AND take_id NOT IN (SELECT take_id FROM hidden_markets)`;
    if (!m) continue;
    const about = `@${m.creator_handle}'s ${m.asset} call`;
    const url = `/take/${e.takeId}`;
    const base = { takeId: e.takeId, eventId: e.id, url };

    const title = RECEIVED[e.kind];
    if (title && e.wallet && e.usdc > 0) {
      notes.push({ ...base, wallet: e.wallet, kind: "received", title: `+${money(e.usdc)}`, body: `${title} on ${about}.` });
      continue;
    }

    if (e.kind === "resolve" || e.kind === "launch" || e.kind === "void") {
      const side = e.side === "yes" ? "Yes" : "No";
      const [kind, head, body] =
        e.kind === "resolve"
          ? (["resolved", `Resolved ${side}`, `${about} is settled. If your side won, claim your winnings.`] as const)
          : e.kind === "launch"
            ? (["live", "A market you hold is live", `${about} left the pre-market. Odds move with every trade now.`] as const)
            : (["voided", "Market refunded", `${about} did not go live. Your pre-market order is refundable.`] as const);
      for (const h of await holders(e.takeId)) notes.push({ ...base, wallet: h.wallet, kind, title: head, body });
      continue;
    }

    if ((e.kind !== "order" && e.kind !== "buy") || !e.wallet || !e.side || !e.action) continue;
    const who = await nameOf(e.wallet);
    const verb = e.action === "back" ? "backed" : "faded";
    const tailUrl = `/take/${e.takeId}?side=${e.action}&amt=${Math.max(1, Math.round(e.usdc / 1e6))}&tail=${e.wallet}`;

    // A trade placed from a Tail link. The browser may record it after this event lands; the API
    // writes the same two notes then, and the event id keeps them from doubling.
    const [tail] = await pg()`SELECT tailed FROM tails WHERE sig = ${e.signature} AND wallet = ${e.wallet}`;
    if (tail) notes.push(...(await tailNotes(e, tail.tailed, about, verb)));

    for (const f of await pg()`SELECT follower FROM follows WHERE wallet = ${e.wallet} AND follower <> ${e.wallet}`)
      notes.push({ ...base, wallet: f.follower, kind: "follow-bet", actor: e.wallet, url: tailUrl, title: `${who} ${verb} ${m.asset}`, body: `${money(e.usdc)} on ${about}. Tail it?` });

    // Holders of the other side only, once per market per half hour. A hedger is on both sides and
    // against nobody.
    const other = (await (e.side === "yes"
      ? pg()`SELECT wallet FROM positions WHERE take_id = ${e.takeId} AND wallet <> ${e.wallet} AND wallet <> ${HOUSE_WALLET}
          AND (premarket_no > 0 OR no_shares > 0) AND premarket_yes = 0 AND yes_shares = 0`
      : pg()`SELECT wallet FROM positions WHERE take_id = ${e.takeId} AND wallet <> ${e.wallet} AND wallet <> ${HOUSE_WALLET}
          AND (premarket_yes > 0 OR yes_shares > 0) AND premarket_no = 0 AND no_shares = 0`)) as { wallet: string }[];
    for (const o of other) {
      const key = `note:against:${e.takeId}:${o.wallet}`;
      if (!(await once(key, AGAINST_EVERY_SECS))) continue;
      taken.push(key);
      notes.push({ ...base, wallet: o.wallet, kind: "against", actor: e.wallet, title: "Someone bet against you", body: `${who} put ${money(e.usdc)} on the other side of ${about}.` });
    }
  }
  if (notes.length) await addNotes(notes);
}
