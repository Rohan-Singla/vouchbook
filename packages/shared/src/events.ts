/**
 * One thing that happened on a market, as the indexer publishes it to the `chain.events` topic
 * (keyed by take id, so one market's events stay in order). Postgres, ClickHouse and the live
 * feed all read this shape. Amounts are micro-units (6 decimals) as plain integers.
 */
export interface ChainEvent {
  /** `${signature}:${instruction index}`, unique per event and stable across replays. */
  id: string;
  signature: string;
  slot: number;
  /** Block time, unix seconds. */
  ts: number;
  takeId: number;
  kind: ChainEventKind;
  /** Signer for user actions; null for the keeper's launch, resolve and void. */
  wallet: string | null;
  /** The outcome the event is about: the side ordered, bought or sold, or the winning side. */
  side: "yes" | "no" | null;
  /** The same side relative to the creator's call. */
  action: "back" | "fade" | null;
  /** mUSDC the wallet paid (order, buy) or received (sell, redeem, claim, refund), always >= 0. */
  usdc: number;
  /** Shares bought or sold (for redeem: pairs, so this many of each side), always >= 0. */
  shares: number;
  /** The market's Yes price after this event, when the event moves it. */
  yesPrice: number | null;
}

/** `redeem`: a matched Yes and No pair swapped back for 1 mUSDC each (pm-AMM `redeem_pair`). */
export type ChainEventKind = "order" | "buy" | "sell" | "redeem" | "claim" | "refund" | "launch" | "resolve" | "void";

/** Server-side settings; a second deployment on the same infrastructure (the order-book branch) sets its own. */
const serverEnv = (k: string) => (typeof process !== "undefined" ? process.env?.[k] : undefined);

export const CHAIN_EVENTS_TOPIC = serverEnv("CHAIN_EVENTS_TOPIC") ?? "chain.events";

/** Valkey channels the projector publishes on and the API's WebSocket relays. */
export const marketChannel = (takeId: number) => `market:${takeId}`;
export const MARKETS_CHANNEL = "markets";
/** The Valkey pub/sub channel behind MARKETS_CHANNEL. Pub/sub ignores the database number, so two deployments sharing one Valkey need different names. */
export const LIVE_CHANNEL = serverEnv("LIVE_CHANNEL") ?? MARKETS_CHANNEL;
/** Valkey key holding the market's latest snapshot (the API's /markets reads these). */
export const marketKey = (takeId: number) => `market:${takeId}`;
