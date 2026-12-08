import { cached, chQuery, pg } from "@backtake/db";
import { HOUSE_WALLET } from "@backtake/shared";

/**
 * Creator scorecards and trader P&L, from what actually moved: ClickHouse has every order, trade,
 * claim and refund per wallet, Postgres has each market's outcome and what is still unclaimed.
 * A wallet's result on a finished market = paid out + still claimable - paid in. Finished means
 * resolved and settled, refunded or cancelled. Void markets refund pro-rata from whatever the vault
 * still holds, so they are left out of P&L rather than estimated.
 */

export interface SideResult {
  /** Wallets that put money on this side across the creator's finished markets. */
  wallets: number;
  /** mUSDC they paid in. */
  spent: number;
  /** What they got back or can still claim, minus what they paid. */
  net: number;
}

export interface CreatorScore {
  handle: string;
  calls: number;
  open: number;
  settled: number;
  called: number;
  /** called / settled, null before anything settles. */
  hitRate: number | null;
  /** Pre-market orders plus AMM trades on their markets, mUSDC. */
  volume: number;
  backers: SideResult;
  faders: SideResult;
  /** Average chance the market gave them when trading opened. */
  avgConfidence: number | null;
  lastCallAt: number;
}

export interface TraderScore {
  wallet: string;
  markets: number;
  won: number;
  spent: number;
  pnl: number;
}

interface MarketRow {
  take_id: string;
  creator_handle: string;
  creator_side: "yes" | "no";
  status: string;
  volume_usdc: number;
  resolution: { outcome: Record<string, unknown> } | null;
  vault: { settled: boolean; launched: boolean; payoutPool: string; yesTotal: string; noTotal: string; priceBps: number };
  created: string;
}

interface Flow {
  take_id: string;
  wallet: string;
  back_spent: number;
  fade_spent: number;
  received: number;
  premarket_closed: number;
}

const OPEN = new Set(["open"]);

/** Hidden markets (test markets, misquoted listings) count toward nobody's record. */
async function load() {
  const [markets, positions, flows] = await Promise.all([
    pg()`SELECT take_id, creator_handle, creator_side, status, volume_usdc, resolution, vault, terms->>'createdAt' AS created FROM markets
        WHERE take_id NOT IN (SELECT take_id FROM hidden_markets)` as Promise<MarketRow[]>,
    pg()`SELECT wallet, take_id, premarket_yes, premarket_no, yes_shares, no_shares FROM positions`,
    chQuery<Flow>(
      `SELECT take_id, wallet,
              sumIf(usdc, kind IN ('order', 'buy') AND action = 'back') AS back_spent,
              sumIf(usdc, kind IN ('order', 'buy') AND action = 'fade') AS fade_spent,
              sumIf(usdc, kind IN ('sell', 'redeem', 'claim', 'refund')) AS received,
              countIf(kind = 'refund' OR (kind = 'claim' AND side IS NULL)) AS premarket_closed
       FROM market_events FINAL WHERE wallet IS NOT NULL GROUP BY take_id, wallet`,
    ),
  ]);
  const pos = new Map<string, any>(positions.map((p: any) => [`${p.take_id}:${p.wallet}`, p]));
  return { markets, pos, flows };
}

const outcomeOf = (m: MarketRow) => (m.resolution ? (Object.keys(m.resolution.outcome)[0] as "yes" | "no") : null);
const finished = (m: MarketRow) => (m.status === "resolved" && m.vault.settled) || m.status === "refunded" || m.status === "cancelled";

/** mUSDC (micro-units) a wallet can still collect on a finished market. */
function claimable(m: MarketRow, p: any, premarketClosed: boolean): number {
  if (!p) return 0;
  const yesStake = Number(p.premarket_yes);
  const noStake = Number(p.premarket_no);
  if (m.status !== "resolved") return premarketClosed ? 0 : yesStake + noStake; // refunded 1:1
  const won = outcomeOf(m)!;
  const stake = won === "yes" ? yesStake : noStake;
  const total = Number(won === "yes" ? m.vault.yesTotal : m.vault.noTotal);
  // Same integer rule as the vault (and the SDK's betPayout); the product can pass 2^53.
  const fromPool =
    !premarketClosed && stake > 0 && total > 0 ? Number((BigInt(m.vault.payoutPool) * BigInt(won === "yes" ? p.premarket_yes : p.premarket_no)) / BigInt(won === "yes" ? m.vault.yesTotal : m.vault.noTotal)) : 0;
  return fromPool + Number(won === "yes" ? p.yes_shares : p.no_shares);
}

/**
 * Both score lists come from one results() pass: callers arriving while it runs share it, so a
 * cache expiry under load costs one set of scans, not one per request.
 */
let inflight: ReturnType<typeof computeResults> | null = null;
function results() {
  inflight ??= computeResults().finally(() => {
    inflight = null;
  });
  return inflight;
}

/**
 * Which side a wallet took on a market. A wallet that put nearly as much against the creator as
 * for them (the smaller side at least HEDGED_RATIO of the larger) took no real side: it is a
 * hedger, counted in its own P&L but not as a backer or a fader in the creator's scorecard.
 */
const HEDGED_RATIO = 0.8;
function sideOf(back: number, fade: number): "back" | "fade" | "both" {
  if (Math.min(back, fade) >= HEDGED_RATIO * Math.max(back, fade)) return "both";
  return back > fade ? "back" : "fade";
}

/** Per (market, wallet) results on finished markets, in mUSDC. */
async function computeResults() {
  const { markets, pos, flows } = await load();
  const byId = new Map(markets.map((m) => [Number(m.take_id), m]));
  const out: { m: MarketRow; wallet: string; side: "back" | "fade" | "both"; spent: number; net: number }[] = [];
  for (const f of flows) {
    // The house seeds both sides so markets can open; it is liquidity, not a trader or a backer.
    if (f.wallet === HOUSE_WALLET) continue;
    const m = byId.get(Number(f.take_id));
    if (!m || !finished(m)) continue;
    const back = Number(f.back_spent);
    const fade = Number(f.fade_spent);
    const spent = back + fade;
    if (spent <= 0) continue;
    const got = Number(f.received) + claimable(m, pos.get(`${f.take_id}:${f.wallet}`), Number(f.premarket_closed) > 0);
    out.push({ m, wallet: f.wallet, side: sideOf(back, fade), spent: spent / 1e6, net: (got - spent) / 1e6 });
  }
  // The house's pre-market seed per market (micro mUSDC): liquidity, not the crowd, so creator
  // confidence leaves it out (the projector already leaves it out of volume).
  const house = new Map<string, { yes: number; no: number }>();
  for (const m of markets) {
    const h = pos.get(`${m.take_id}:${HOUSE_WALLET}`);
    if (h) house.set(m.take_id, { yes: Number(h.premarket_yes), no: Number(h.premarket_no) });
  }
  return { markets, out, house };
}

export const creatorScores = () =>
  cached("api:scores:creators", 15, async (): Promise<CreatorScore[]> => {
    const { markets, out, house } = await results();
    const by = new Map<string, CreatorScore & { confidence: number[] }>();
    const sides = new Map<string, { back: Set<string>; fade: Set<string> }>();
    for (const m of markets) {
      const key = m.creator_handle.toLowerCase();
      const s = by.get(key) ?? {
        handle: m.creator_handle, calls: 0, open: 0, settled: 0, called: 0, hitRate: null, volume: 0,
        backers: { wallets: 0, spent: 0, net: 0 }, faders: { wallets: 0, spent: 0, net: 0 }, avgConfidence: null, lastCallAt: 0, confidence: [],
      };
      s.calls += 1;
      const h = house.get(m.take_id);
      s.volume += Number(m.volume_usdc);
      s.lastCallAt = Math.max(s.lastCallAt, Number(m.created));
      if (OPEN.has(m.status)) s.open += 1;
      const outcome = outcomeOf(m);
      if (outcome) {
        s.settled += 1;
        if (outcome === m.creator_side) s.called += 1;
      }
      // Launch odds are the stake-implied Yes price; turn them into "creator right". With the house
      // in, the crowd's own split is used, and a market only the house took both sides of says
      // nothing about the creator.
      if (m.vault.launched) {
        const yes = Number(m.vault.yesTotal) - (h?.yes ?? 0);
        const no = Number(m.vault.noTotal) - (h?.no ?? 0);
        const pYes = !h ? m.vault.priceBps / 1e4 : yes > 0 && no > 0 ? yes / (yes + no) : null;
        if (pYes !== null) s.confidence.push(m.creator_side === "yes" ? pYes : 1 - pYes);
      }
      by.set(key, s);
    }
    for (const r of out) {
      if (r.side === "both") continue;
      const key = r.m.creator_handle.toLowerCase();
      const s = by.get(key)!;
      const side = r.side === "back" ? s.backers : s.faders;
      side.spent += r.spent;
      side.net += r.net;
      const set = sides.get(key) ?? { back: new Set(), fade: new Set() };
      set[r.side].add(r.wallet);
      sides.set(key, set);
    }
    return [...by.entries()]
      .map(([key, { confidence, ...s }]) => ({
        ...s,
        hitRate: s.settled ? s.called / s.settled : null,
        avgConfidence: confidence.length ? confidence.reduce((a, b) => a + b, 0) / confidence.length : null,
        backers: { ...s.backers, wallets: sides.get(key)?.back.size ?? 0 },
        faders: { ...s.faders, wallets: sides.get(key)?.fade.size ?? 0 },
      }))
      .sort((a, b) => b.called - a.called || (b.hitRate ?? -1) - (a.hitRate ?? -1) || b.volume - a.volume);
  });

export const traderScores = () =>
  cached("api:scores:traders", 15, async (): Promise<TraderScore[]> => {
    const { out } = await results();
    const by = new Map<string, TraderScore>();
    for (const r of out) {
      const t = by.get(r.wallet) ?? { wallet: r.wallet, markets: 0, won: 0, spent: 0, pnl: 0 };
      t.markets += 1;
      t.spent += r.spent;
      t.pnl += r.net;
      if (r.net > 0) t.won += 1;
      by.set(r.wallet, t);
    }
    return [...by.values()].sort((a, b) => b.pnl - a.pnl);
  });

/** One wallet set's results on finished markets, newest market first (a trader profile). */
export async function walletResults(wallets: string[]) {
  const set = new Set(wallets);
  const { out } = await results();
  return out
    .filter((r) => set.has(r.wallet))
    .map((r) => ({ takeId: Number(r.m.take_id), creator: r.m.creator_handle, side: r.side, spent: r.spent, net: r.net }))
    .sort((a, b) => b.takeId - a.takeId);
}
