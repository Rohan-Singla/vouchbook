import { MARKETS_CHANNEL, type ChainEvent, type NoteKind } from "@backtake/shared";
import { pg, redis } from "./index";
import { withDeadline } from "./cache";

export interface NewNote {
  wallet: string;
  kind: NoteKind;
  title: string;
  body: string;
  url: string;
  actor?: string | null;
  takeId?: number | null;
  /** The chain event behind it: the same wallet, kind and event are written once, however often it is replayed. */
  eventId?: string | null;
}

/**
 * Store in-app notifications and tell each wallet's open tabs (the API relays `{ notify: wallet }`
 * to the `notify:<wallet>` WebSocket topic). A failed announce is fine: the bell refetches on load.
 */
export async function addNotes(notes: NewNote[]) {
  // In parallel: a market resolving writes one note per holder, and the pool spreads them out.
  const written = await Promise.all(
    notes.map(async (n) => {
      const rows = await pg()`INSERT INTO notifications (wallet, kind, title, body, url, actor, take_id, event_id)
        VALUES (${n.wallet}, ${n.kind}, ${n.title}, ${n.body}, ${n.url}, ${n.actor ?? null}, ${n.takeId ?? null}, ${n.eventId ?? null})
        ON CONFLICT DO NOTHING RETURNING id`;
      return rows.length ? n.wallet : null;
    }),
  );
  const fresh = new Set(written.filter((w): w is string => w !== null));
  await Promise.all([...fresh].map((wallet) => withDeadline(redis().publish(MARKETS_CHANNEL, JSON.stringify({ notify: wallet })), 1000).catch(() => {})));
}

export const money = (micro: number) => `${(micro / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} mUSDC`;

/** A trader as notifications name them: their X handle if they show it, else a short address. */
export async function nameOf(wallet: string) {
  const [name] = await pg()`SELECT x_handle FROM trader_names WHERE wallet = ${wallet}`;
  return name ? `@${name.x_handle}` : `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;
}

/** "You tailed @y" for the tailer and "@x tailed your bet" for the trader they copied. */
export async function tailNotes(e: Pick<ChainEvent, "id" | "takeId" | "usdc" | "wallet">, tailed: string, about: string, verb: string): Promise<NewNote[]> {
  if (!e.wallet || tailed === e.wallet) return [];
  const base = { takeId: e.takeId, eventId: e.id, url: `/take/${e.takeId}` };
  return [
    { ...base, wallet: e.wallet, kind: "you-tailed", actor: tailed, title: `You tailed ${await nameOf(tailed)}`, body: `${money(e.usdc)} ${verb} on ${about}.` },
    { ...base, wallet: tailed, kind: "tailed", actor: e.wallet, title: `${await nameOf(e.wallet)} tailed your bet`, body: `They put ${money(e.usdc)} behind you on ${about}.` },
  ];
}
