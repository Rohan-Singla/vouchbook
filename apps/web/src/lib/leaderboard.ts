"use client";
import { USDC_MINT } from "@backtake/shared";
import { connection } from "./chain";
import { payout } from "./portfolio";
import { fetchChallengers } from "./position";
import type { Take } from "./takes";

export interface CreatorRow {
  handle: string;
  listed: number;
  settled: number;
  called: number;
  /** mUSDC staked on their markets, both sides. */
  volume: number;
}

export interface TraderRow {
  owner: string;
  markets: number;
  won: number;
  staked: number;
  pnl: number;
}

export function creatorBoard(takes: Take[]): CreatorRow[] {
  const by = new Map<string, CreatorRow>();
  for (const t of takes) {
    const r = by.get(t.handle) ?? { handle: t.handle, listed: 0, settled: 0, called: 0, volume: 0 };
    r.listed += 1;
    r.volume += t.backTotal + t.fadeTotal;
    if (t.resolution) {
      r.settled += 1;
      if (t.resolution.outcome === t.creatorSide) r.called += 1;
    }
    by.set(t.handle, r);
  }
  return [...by.values()].sort((a, b) => b.called - a.called || b.called / (b.settled || 1) - a.called / (a.settled || 1) || b.volume - a.volume);
}

/**
 * Traders ranked by realised P&L on finished markets (settled, refunded or void). Read from each
 * market's own transactions: what every signer paid into the bet vault or the AMM and took back
 * out, plus winnings still unclaimed. Claimed positions are closed on-chain, so they can only be
 * counted from history.
 */
export async function traderBoard(takes: Take[]): Promise<TraderRow[]> {
  const done = takes.filter((t) => (t.resolution && t.vault.settled) || t.phase === "refunded" || t.vault.voided);
  // History reads go to the configured RPC: the public one rate-limits getTransaction hard.
  const conn = connection();
  const mint = USDC_MINT.toBase58();
  const by = new Map<string, TraderRow>();
  const row = (owner: string) => {
    const r = by.get(owner) ?? { owner, markets: 0, won: 0, staked: 0, pnl: 0 };
    by.set(owner, r);
    return r;
  };

  for (const t of done) {
    const keys = [t.betVault, ...(t.vault.launched ? [t.vault.market] : [])];
    const sigs = new Set<string>();
    for (const k of keys) for (const s of await conn.getSignaturesForAddress(k, { limit: 1000 })) if (!s.err) sigs.add(s.signature);
    const list = [...sigs];
    const net = new Map<string, { in: number; out: number }>();
    for (let i = 0; i < list.length; i += 20) {
      for (const tx of await conn.getParsedTransactions(list.slice(i, i + 20), { maxSupportedTransactionVersion: 0 })) {
        if (!tx?.meta) continue;
        const signers = new Set(tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey.toBase58()));
        const bal = (l: typeof tx.meta.preTokenBalances, o: string) => Number(l?.find((b) => b.owner === o && b.mint === mint)?.uiTokenAmount.uiAmount ?? 0);
        for (const o of signers) {
          const d = bal(tx.meta.postTokenBalances, o) - bal(tx.meta.preTokenBalances, o);
          if (d === 0) continue;
          const n = net.get(o) ?? { in: 0, out: 0 };
          if (d < 0) n.in += -d;
          else n.out += d;
          net.set(o, n);
        }
      }
    }
    // Money still to collect counts: claim_bet and claim_winnings close positions, so anything
    // still open is a payout or refund that has not been claimed yet.
    const add = (o: string, amount: number) => {
      const n = net.get(o) ?? { in: 0, out: 0 };
      n.out += amount;
      net.set(o, n);
    };
    const backWon = t.resolution ? t.resolution.outcome === t.creatorSide : null;
    const challengers = await fetchChallengers(t);
    if (backWon === null) {
      if (!t.vault.voided) {
        // Refunded before launch: refund_bet returns every stake 1:1.
        for (const c of challengers) add(c.owner.toBase58(), c.back + c.fade);
      } else {
        // Void after launch: claim_bet refunds pro-rata from what the vault holds, which can be less
        // than the stakes once half the pot went through the AMM.
        const held = (await conn.getParsedTokenAccountsByOwner(t.betVault, { mint: USDC_MINT })).value.reduce(
          (s, a) => s + Number(a.account.data.parsed?.info?.tokenAmount?.uiAmount ?? 0),
          0,
        );
        const unclaimed = challengers.reduce((s, c) => s + c.back + c.fade, 0);
        for (const c of challengers) add(c.owner.toBase58(), payout(held, c.back + c.fade, unclaimed));
      }
    } else {
      const pool = t.vault.payoutPool.toNumber() / 1e6;
      const winners = backWon ? t.backTotal : t.fadeTotal;
      for (const c of challengers) {
        const stake = backWon ? c.back : c.fade;
        if (stake > 0) add(c.owner.toBase58(), payout(pool, stake, winners));
      }
      // Unclaimed winning shares from the live market pay 1 mUSDC each. Only wallets that traded
      // this market count, so the AMM's own reserve account is never mistaken for a trader.
      if (t.market) {
        const winMint = t.resolution!.outcome === "yes" ? t.market.yesMint : t.market.noMint;
        const largest = await conn.getTokenLargestAccounts(winMint);
        const infos = await conn.getMultipleParsedAccounts(largest.value.map((a) => a.address));
        infos.value.forEach((info) => {
          const parsed = info?.data && "parsed" in info.data ? info.data.parsed : null;
          const owner: string | undefined = parsed?.info?.owner;
          const amount = Number(parsed?.info?.tokenAmount?.uiAmount ?? 0);
          if (owner && amount > 0 && net.has(owner)) add(owner, amount);
        });
      }
    }
    for (const [o, n] of net) {
      const r = row(o);
      r.markets += 1;
      r.staked += n.in;
      r.pnl += n.out - n.in;
      if (n.out > n.in) r.won += 1;
    }
  }
  return [...by.values()].filter((r) => r.staked > 0).sort((a, b) => b.pnl - a.pnl);
}
