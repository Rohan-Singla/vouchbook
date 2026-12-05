/**
 * The order-book exchange from the browser: the wallet's exchange balance and positions (read from
 * chain), deposits and withdrawals (transactions), and orders and cancels (signed messages sent to
 * the matcher through the API). Placing or cancelling an order costs no fee and no transaction.
 */
"use client";
import { useCallback, useEffect, useState } from "react";
import { BN, Program } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import {
  USDC_MINT,
  exchangePdas,
  newNonce,
  orderMessage,
  vouchExchangeIdl,
  type Order,
  type OrderSide,
  type Outcome,
  type VouchExchange,
} from "@backtake/shared";
import { useLive } from "./live";
import { useWallet, type Wallet } from "./wallet";

const toBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const UNIT = 1_000_000;

export interface BookLevel {
  yesPriceBps: number;
  size: number;
  orders: number;
}

export interface BookView {
  takeId: number;
  market: string;
  phase: "auction" | "opening" | "live" | "refunded" | "closed";
  auctionEndTs: number;
  tradingEndTs: number;
  minTotal: number;
  lastYesPriceBps: number | null;
  clearingYesPriceBps: number | null;
  /** Pre-market: the Yes price and volume (shares) the opening auction would clear at now. */
  indicative: { yesPriceBps: number; volume: number } | null;
  bids: BookLevel[];
  asks: BookLevel[];
}

export interface MyOrder {
  takeId: number;
  nonce: string;
  side: OrderSide;
  outcome: Outcome;
  priceBps: number;
  size: number;
  filled: number;
  status: string;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/exchange${path}`, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
  return json as T;
}

/** The live book for a market: fetched once, then pushed over the WebSocket. Null when not trading. */
export function useBook(takeId: number) {
  const [book, setBook] = useState<BookView | null>(null);
  const load = useCallback(() => {
    api<BookView>(`/book?takeId=${takeId}`)
      .then(setBook)
      .catch(() => setBook(null));
  }, [takeId]);
  useEffect(load, [load]);
  useLive(`book:${takeId}`, (m) => setBook(m as unknown as BookView));
  return { book, reload: load };
}

export const cancelMessage = (nonce: string) => `Vouchbook cancel\nnonce ${nonce}`;

/** The exchange program signing as the active wallet, or null with none connected. */
export const exchangeProgram = (w: Wallet) => (w.provider ? new Program<VouchExchange>(vouchExchangeIdl as VouchExchange, w.provider) : null);

export interface Holdings {
  /** Free mUSDC in the exchange. */
  balance: number;
  yes: number;
  no: number;
}

/**
 * The connected wallet on one market: exchange balance, shares, open orders, and every action.
 * Amounts in and out are whole mUSDC and shares; prices are probabilities (0.62).
 */
export function useExchange(market: PublicKey | null, takeId: number | null) {
  const w = useWallet();
  const owner = w.publicKey;
  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const [orders, setOrders] = useState<MyOrder[]>([]);

  const refresh = useCallback(async () => {
    const p = exchangeProgram(w);
    if (!p || !owner) return setHoldings(null);
    const [trader, pos] = await Promise.all([
      p.account.trader.fetchNullable(exchangePdas.trader(owner)),
      market ? p.account.position.fetchNullable(exchangePdas.position(market, owner)) : null,
    ]);
    setHoldings({
      balance: trader ? Number(trader.balance.toString()) / UNIT : 0,
      yes: pos ? Number(pos.yes.toString()) / UNIT : 0,
      no: pos ? Number(pos.no.toString()) / UNIT : 0,
    });
    if (takeId !== null) {
      const r = await api<{ orders: MyOrder[] }>(`/orders?owner=${owner.toBase58()}&takeId=${takeId}`).catch(() => ({ orders: [] }));
      setOrders(r.orders);
    }
  }, [w.provider, owner?.toBase58(), market?.toBase58(), takeId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    refresh().catch(() => {});
  }, [refresh]);

  const vault = async (p: Program<VouchExchange>) => (await p.account.config.fetch(exchangePdas.config())).vault;
  const ata = () => getAssociatedTokenAddressSync(USDC_MINT, owner!);

  const deposit = async (amount: number) => {
    const p = exchangeProgram(w)!;
    const sig = await p.methods
      .deposit(new BN(Math.round(amount * UNIT)))
      .accountsPartial({ config: exchangePdas.config(), source: ata(), vault: await vault(p), owner: owner! })
      .rpc();
    await Promise.allSettled([refresh(), w.refresh()]);
    return sig;
  };

  const withdraw = async (amount: number) => {
    const p = exchangeProgram(w)!;
    const sig = await p.methods
      .withdraw(new BN(Math.round(amount * UNIT)))
      .accountsPartial({ config: exchangePdas.config(), destination: ata(), vault: await vault(p), owner: owner! })
      .rpc();
    await Promise.allSettled([refresh(), w.refresh()]);
    return sig;
  };

  /** Sign and send a limit order. `price` is the order's own outcome price (0.01 to 0.99). */
  const order = async (side: OrderSide, outcome: Outcome, price: number, shares: number) => {
    if (!w.signMessage || !owner || !market || takeId === null) throw new Error("Connect a wallet that can sign messages");
    const o: Order = {
      owner: owner.toBase58(),
      side,
      outcome,
      priceBps: Math.round(price * 10_000),
      size: Math.round(shares * UNIT),
      nonce: newNonce(),
      expiry: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
    };
    const signature = toBase64(await w.signMessage(new TextEncoder().encode(orderMessage(o, market.toBase58()))));
    const r = await api<{ status: string; filled: number; matches: { size: number; yesPriceBps: number }[] }>("/orders", { takeId, ...o, signature });
    // Matches settle on chain a second or two later.
    setTimeout(() => refresh().catch(() => {}), 2500);
    await refresh();
    return r;
  };

  const cancel = async (nonce: string) => {
    if (!w.signMessage || !owner) throw new Error("Connect a wallet that can sign messages");
    const signature = toBase64(await w.signMessage(new TextEncoder().encode(cancelMessage(nonce))));
    await api("/cancel", { owner: owner.toBase58(), nonce, signature });
    await refresh();
  };

  /** After resolution: winning shares (and any pre-market bonus) into the exchange balance. */
  const redeem = async () => {
    const p = exchangeProgram(w)!;
    const sig = await p.methods.redeem().accountsPartial({ market: market!, owner: owner! }).rpc();
    await refresh();
    return sig;
  };

  const claimCreatorFee = async () => {
    const p = exchangeProgram(w)!;
    const sig = await p.methods.claimCreatorFee().accountsPartial({ market: market!, creator: owner! }).rpc();
    await refresh();
    return sig;
  };

  return { holdings, orders, refresh, deposit, withdraw, order, cancel, redeem, claimCreatorFee, canSign: !!w.signMessage && !!w.provider };
}
