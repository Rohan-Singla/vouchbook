/**
 * A trading client for a local keypair: deposit and withdraw on chain, place and cancel signed
 * orders through the API. Used by the house market maker and by scripted tests.
 */
import { BN } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { exchangeProgram, signBytes } from "@backtake/chain";
import { USDC_MINT, exchangePdas, newNonce, orderMessage, type Order, type OrderSide, type Outcome } from "@backtake/shared";
import { cancelMessage } from "./messages";

export class Trader {
  readonly program;
  constructor(
    readonly kp: Keypair,
    readonly api = process.env.API_URL ?? "http://localhost:4000",
  ) {
    this.program = exchangeProgram(kp);
  }

  get owner() {
    return this.kp.publicKey.toBase58();
  }

  async balance(): Promise<number> {
    const t = await this.program.account.trader.fetchNullable(exchangePdas.trader(this.kp.publicKey));
    return t ? Number(t.balance.toString()) : 0;
  }

  private async vault() {
    return (await this.program.account.config.fetch(exchangePdas.config())).vault;
  }

  async deposit(amount: number) {
    return this.program.methods
      .deposit(new BN(amount))
      .accountsPartial({ config: exchangePdas.config(), source: getAssociatedTokenAddressSync(USDC_MINT, this.kp.publicKey), vault: await this.vault(), owner: this.kp.publicKey })
      .rpc();
  }

  async withdraw(amount: number) {
    return this.program.methods
      .withdraw(new BN(amount))
      .accountsPartial({ config: exchangePdas.config(), destination: getAssociatedTokenAddressSync(USDC_MINT, this.kp.publicKey), vault: await this.vault(), owner: this.kp.publicKey })
      .rpc();
  }

  async redeem(market: PublicKey) {
    return this.program.methods.redeem().accountsPartial({ market, owner: this.kp.publicKey }).rpc();
  }

  private async call(path: string, body?: unknown) {
    const res = await fetch(`${this.api}/api/exchange${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok) throw new Error(String(json.error ?? res.status));
    return json;
  }

  book(takeId: number) {
    return this.call(`/book?takeId=${takeId}`) as unknown as Promise<BookView>;
  }

  async order(takeId: number, market: string, side: OrderSide, outcome: Outcome, priceBps: number, size: number, ttlSecs = 3600) {
    const o: Order = { owner: this.owner, side, outcome, priceBps, size, nonce: newNonce(), expiry: Math.floor(Date.now() / 1000) + ttlSecs };
    const signature = Buffer.from(signBytes(this.kp, new TextEncoder().encode(orderMessage(o, market)))).toString("base64");
    const r = await this.call("/orders", { takeId, ...o, signature });
    return { ...o, ...r } as Order & { status: string; filled: number };
  }

  cancel(nonce: string) {
    const signature = Buffer.from(signBytes(this.kp, new TextEncoder().encode(cancelMessage(nonce)))).toString("base64");
    return this.call("/cancel", { owner: this.owner, nonce, signature });
  }

  async openOrders(takeId: number) {
    const { orders } = (await this.call(`/orders?owner=${this.owner}&takeId=${takeId}`)) as { orders: { nonce: string; status: string }[] };
    return orders.filter((o) => o.status === "open");
  }
}

export interface BookView {
  takeId: number;
  market: string;
  phase: string;
  tradingEndTs: number;
  lastYesPriceBps: number | null;
  clearingYesPriceBps: number | null;
  indicative: { yesPriceBps: number; volume: number } | null;
  bids: { yesPriceBps: number; size: number }[];
  asks: { yesPriceBps: number; size: number }[];
}
