"use client";
import { useConnectWallet } from "./connect-wallet";
import { sideText } from "@/lib/market-text";
import { useEffect, useMemo, useState } from "react";
import { explorer } from "@/lib/chain";
import { musdc, pct } from "@/lib/format";
import { formatOdds, useOddsFormat } from "@/lib/prefs";
import { useBook, useExchange, type BookLevel, type BookView } from "@/lib/exchange";
import { backOdds, sideFor, type Take } from "@/lib/takes";
import { useWallet } from "@/lib/wallet";
import { OddsBar } from "./odds-bar";
import { ShareLink } from "./share-link";
import { tradeText, winText } from "@/lib/share";

type Action = "back" | "fade";
type Outcome = "yes" | "no";
const CHIPS = [5, 10, 25, 50];
/** Live trades pay this on the taking side; resting orders and the opening auction pay nothing. */
const TAKER_FEE = 0.02;

const cents = (p: number) => `${Math.round(p * 100)}¢`;

/** One side of the book seen as `outcome` prices: a No buyer sees Yes bids as No asks at 1 - p. */
function sideBook(book: BookView | null, outcome: Outcome) {
  if (!book) return { bids: [] as BookLevel[], asks: [] as BookLevel[] };
  if (outcome === "yes") return { bids: book.bids, asks: book.asks };
  const flip = (l: BookLevel) => ({ ...l, yesPriceBps: 10_000 - l.yesPriceBps });
  return { bids: book.asks.map(flip), asks: book.bids.map(flip) };
}

export function Slip({ take, onDone, initialAction = "back" }: { take: Take; onDone: () => void; initialAction?: Action }) {
  const wallet = useWallet();
  const connectWallet = useConnectWallet();
  const { book } = useBook(take.id);
  const ex = useExchange(take.book.market, take.id);
  const [action, setAction] = useState<Action>(initialAction);
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [price, setPrice] = useState("");
  const [shares, setShares] = useState("10");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string; sig?: string; share?: string } | null>(null);
  const [format] = useOddsFormat();

  const outcome = sideFor(take, action);
  const odds = backOdds(take);
  const trading = take.phase === "challenge" || take.phase === "live";
  const preMarket = take.phase === "challenge";
  const side = preMarket ? "buy" : mode;
  const { bids, asks } = sideBook(book, outcome);
  const bestAsk = asks[0] ? asks[0].yesPriceBps / 10_000 : null;
  const bestBid = bids[0] ? bids[0].yesPriceBps / 10_000 : null;

  // Start from the price that fills now (or the last trade), and follow the side the user picks.
  useEffect(() => {
    const p = side === "buy" ? (bestAsk ?? (odds !== null ? (action === "back" ? odds : 1 - odds) : 0.5)) : (bestBid ?? 0.5);
    setPrice(String(Math.round(Math.min(0.99, Math.max(0.01, p)) * 100)));
  }, [action, side, take.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = Number(price) / 100;
  const q = Number(shares);
  const priceOk = Number.isFinite(p) && p >= 0.01 && p <= 0.99;
  const sharesOk = Number.isFinite(q) && q >= 0.01;
  const crosses = !preMarket && (side === "buy" ? bestAsk !== null && p >= bestAsk : bestBid !== null && p <= bestBid);
  const notional = priceOk && sharesOk ? p * q : 0;
  const fee = crosses ? notional * TAKER_FEE : 0;
  const held = outcome === "yes" ? (ex.holdings?.yes ?? 0) : (ex.holdings?.no ?? 0);
  const enough = side === "buy" ? (ex.holdings?.balance ?? 0) >= notional * (1 + TAKER_FEE) : held >= q;
  const ready = wallet.status === "ready" && ex.canSign;

  const run = async (label: string, fn: () => Promise<string | null>, share?: string) => {
    setBusy(true);
    setResult(null);
    try {
      const sig = await fn();
      setResult({ ok: true, msg: label, sig: sig ?? undefined, share });
    } catch (e) {
      setResult({ ok: false, msg: String((e as Error).message ?? e).split("\n")[0] });
    } finally {
      setBusy(false);
    }
    onDone();
    setTimeout(onDone, 3000);
  };

  const submit = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await ex.order(side, outcome, p, q);
      const filled = r.filled / 1e6;
      const msg =
        r.status === "filled"
          ? `Filled ${filled.toFixed(2)} ${action} shares`
          : filled > 0
            ? `Filled ${filled.toFixed(2)}, ${(q - filled).toFixed(2)} resting at ${cents(p)}`
            : preMarket
              ? `Order in for the opening auction at up to ${cents(p)}`
              : `Order resting at ${cents(p)}`;
      setResult({ ok: true, msg, share: side === "buy" ? tradeText(take, action, notional) : undefined });
    } catch (e) {
      setResult({ ok: false, msg: String((e as Error).message ?? e).split("\n")[0] });
    } finally {
      setBusy(false);
    }
    onDone();
    setTimeout(onDone, 3000);
  };

  return (
    <div className="slip p-5">
      <div className="flex items-baseline justify-between">
        <span className="label">Trade</span>
        <span className="num text-xs text-paper-3">vol {musdc(take.backTotal + take.fadeTotal + take.tradedUsdc)}</span>
      </div>
      <div className="mt-4">
        <OddsBar back={odds} />
      </div>

      {trading && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[2px] border border-rule bg-rule">
            {(["back", "fade"] as const).map((a) => (
              <button
                key={a}
                onClick={() => setAction(a)}
                className={`py-2.5 text-sm font-medium transition-colors duration-150 ${
                  action === a ? (a === "back" ? "bg-back text-on-accent" : "bg-fade text-on-accent") : "bg-ink-2 text-paper-2 hover:text-paper"
                }`}
              >
                {a === "back" ? "Back" : "Fade"}
                {odds !== null && ` ${formatOdds(a === "back" ? odds : 1 - odds, format)}`}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-paper-3">
            {action === "back" ? "You agree" : "You disagree"}: {sideText(take, outcome)}.
          </p>

          {!preMarket && (
            <div className="mt-4 flex gap-4 text-sm">
              {(["buy", "sell"] as const).map((m) => (
                <button key={m} onClick={() => setMode(m)} className={mode === m ? "text-paper underline decoration-paper-3 underline-offset-4" : "text-paper-3 hover:text-paper-2"}>
                  {m === "buy" ? "Buy" : "Sell"}
                </button>
              ))}
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label={side === "buy" ? "Pay up to" : "Sell at least"} value={price} onChange={setPrice} unit="¢" />
            <Field label="Shares" value={shares} onChange={setShares} unit={action} />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {CHIPS.map((c) => (
              <button key={c} onClick={() => setShares(String(c))} className="num rounded-[2px] border border-rule px-2 py-1 text-xs text-paper-2 hover:border-paper-3">
                {c}
              </button>
            ))}
            {!preMarket && (side === "buy" ? bestAsk : bestBid) !== null && (
              <button
                onClick={() => setPrice(String(Math.round((side === "buy" ? bestAsk! : bestBid!) * 100)))}
                className="num rounded-[2px] border border-rule px-2 py-1 text-xs text-paper-2 hover:border-paper-3"
                title="The price that fills now"
              >
                best {cents(side === "buy" ? bestAsk! : bestBid!)}
              </button>
            )}
          </div>

          <dl className="num mt-5 space-y-1.5 text-xs">
            {side === "buy" ? (
              <>
                <Row k="Costs at most" v={musdc(notional + fee)} />
                <Row k="Pays if right" v={musdc(sharesOk ? q : 0)} />
              </>
            ) : (
              <Row k="You get at least" v={musdc(Math.max(0, notional - fee))} />
            )}
            {crosses && <Row k="Fills now · fee 2%" v={musdc(fee)} hint="Orders that take from the book pay 2%: 1% to Vouchbook, 1% to the creator and pre-market winners." />}
            {!crosses && !preMarket && <Row k="Rests on the book" v="no fee" hint="Orders that wait for a match pay nothing." />}
            {preMarket && <Row k="Opening auction" v="no fee" hint="Everyone in the pre-market fills at one price when it ends." />}
          </dl>

          {wallet.status === "none" ? (
            <button onClick={connectWallet} className="mt-5 w-full rounded-[2px] bg-paper py-3 text-sm font-semibold text-ink">
              Connect wallet to trade
            </button>
          ) : (
            <button
              disabled={!ready || !priceOk || !sharesOk || !enough || busy}
              onClick={submit}
              className={`mt-5 w-full rounded-[2px] py-3 text-sm font-semibold transition-opacity duration-150 disabled:opacity-40 ${
                action === "back" ? "bg-back text-on-accent" : "bg-fade text-on-accent"
              }`}
            >
              {busy
                ? "Signing…"
                : !ready
                  ? wallet.status === "error"
                    ? "Wallet not ready"
                    : "Setting up wallet…"
                  : !priceOk
                    ? "Price between 1¢ and 99¢"
                    : !sharesOk
                      ? "Enter shares"
                      : !enough
                        ? side === "buy"
                          ? "Deposit mUSDC to trade"
                          : `You hold ${held.toFixed(2)} ${action} shares`
                        : `${side === "buy" ? (action === "back" ? "Back" : "Fade") : "Sell"} ${q} at ${cents(p)}`}
            </button>
          )}
          {wallet.status === "none" && (
            <p className="mt-2 text-xs leading-relaxed text-paper-3">
              {wallet.canLogin ? "Connect a wallet to trade, or create one with your X account and get test mUSDC." : "Connect a browser wallet set to devnet to trade."}
            </p>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-paper-3">Orders are signed messages: no transaction, no network fee. Settlement happens on chain.</p>

          {preMarket ? <Auction take={take} book={book} /> : <Ladder bids={bids} asks={asks} onPick={(px) => setPrice(String(Math.round(px * 100)))} />}
        </>
      )}

      {(take.phase === "launching" || take.phase === "observing" || take.phase === "resolving") && (
        <p className="mt-6 text-sm text-paper-2">
          {take.phase === "launching" && "Pre-market ended. Settling the opening auction on chain."}
          {take.phase === "observing" && "Trading is closed while the resolution price is measured."}
          {take.phase === "resolving" && "Deadline passed. Waiting for the final price, then the market resolves."}
        </p>
      )}

      {take.phase === "resolved" && <Claims take={take} ex={ex} busy={busy} run={run} />}
      {take.phase === "void" && <VoidClaim ex={ex} busy={busy} run={run} />}
      {(take.phase === "refunded" || take.phase === "cancelled") && <NotOpened take={take} book={book} />}

      {ex.orders.some((o) => o.status === "open") && (
        <div className="mt-6 border-t border-rule pt-4">
          <span className="label">Your open orders</span>
          <ul className="num mt-2 space-y-1.5 text-xs">
            {ex.orders
              .filter((o) => o.status === "open")
              .map((o) => {
                const a = o.outcome === take.creatorSide ? "back" : "fade";
                return (
                  <li key={o.nonce} className="flex items-center justify-between gap-3">
                    <span className={a === "back" ? "text-back" : "text-fade"}>
                      {o.side} {((o.size - o.filled) / 1e6).toFixed(2)} {a} at {cents(o.priceBps / 10_000)}
                    </span>
                    <button disabled={busy} onClick={() => run("Order cancelled", async () => (await ex.cancel(o.nonce), null))} className="text-paper-3 underline underline-offset-2 hover:text-paper">
                      cancel
                    </button>
                  </li>
                );
              })}
          </ul>
        </div>
      )}

      {ex.holdings && ex.holdings.yes + ex.holdings.no > 0 && (
        <div className="mt-6 border-t border-rule pt-4">
          <span className="label">Your position</span>
          <dl className="num mt-2 space-y-1.5 text-xs">
            {(take.creatorSide === "yes" ? ex.holdings.yes : ex.holdings.no) > 0 && <Row k="Back shares" v={(take.creatorSide === "yes" ? ex.holdings.yes : ex.holdings.no).toFixed(2)} tone="back" />}
            {(take.creatorSide === "yes" ? ex.holdings.no : ex.holdings.yes) > 0 && <Row k="Fade shares" v={(take.creatorSide === "yes" ? ex.holdings.no : ex.holdings.yes).toFixed(2)} tone="fade" />}
          </dl>
        </div>
      )}

      {wallet.publicKey && <Funds ex={ex} walletUsdc={wallet.balances?.usdc ?? 0} busy={busy} run={run} />}

      {result && (
        <p className={`num mt-4 text-xs ${result.ok ? "text-paper-2" : "text-fade"}`}>
          {result.msg}
          {result.sig && (
            <>
              {" · "}
              <a href={explorer("tx", result.sig)} target="_blank" rel="noreferrer" className="underline decoration-paper-3 underline-offset-2">
                view tx
              </a>
            </>
          )}
          {result.share && (
            <>
              {" · "}
              <ShareLink text={result.share} path={`/take/${take.id}`} label="Share on X" className="text-back underline underline-offset-2" />
            </>
          )}
        </p>
      )}
      {odds !== null && take.phase === "live" && <p className="mt-4 text-xs text-paper-3">Market says {pct(odds)} the creator is right.</p>}
    </div>
  );
}

type Ex = ReturnType<typeof useExchange>;
type Run = (label: string, fn: () => Promise<string | null>, share?: string) => Promise<void>;

function Field({ label, value, onChange, unit }: { label: string; value: string; onChange: (v: string) => void; unit: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <div className="mt-2 flex items-center rounded-[2px] border border-rule bg-ink focus-within:border-paper-3">
        <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} className="num w-full min-w-0 bg-transparent px-3 py-2.5 text-lg outline-none" />
        <span className="num pr-3 text-xs text-paper-3">{unit}</span>
      </div>
    </label>
  );
}

/** The book from the chosen side: offers above, bids below, best prices in the middle. */
function Ladder({ bids, asks, onPick }: { bids: BookLevel[]; asks: BookLevel[]; onPick: (price: number) => void }) {
  const top = [...asks.slice(0, 5)].reverse();
  const bottom = bids.slice(0, 5);
  const max = Math.max(1, ...top.map((l) => l.size), ...bottom.map((l) => l.size));
  const row = (l: BookLevel, kind: "ask" | "bid") => (
    <button key={`${kind}${l.yesPriceBps}`} onClick={() => onPick(l.yesPriceBps / 10_000)} className="relative flex w-full justify-between px-2 py-1 text-left hover:bg-ink-3">
      <span className={`absolute inset-y-0 right-0 ${kind === "ask" ? "bg-fade/10" : "bg-back/10"}`} style={{ width: `${(l.size / max) * 100}%` }} />
      <span className={`relative ${kind === "ask" ? "text-fade" : "text-back"}`}>{cents(l.yesPriceBps / 10_000)}</span>
      <span className="relative text-paper-2">{(l.size / 1e6).toFixed(2)}</span>
    </button>
  );
  return (
    <div className="mt-6 border-t border-rule pt-4">
      <div className="flex justify-between">
        <span className="label">Order book</span>
        <span className="label">shares</span>
      </div>
      <div className="num mt-2 text-xs">
        {top.length ? top.map((l) => row(l, "ask")) : <p className="px-2 py-1 text-paper-3">No offers. Your buy will rest.</p>}
        <div className="my-1 border-t border-dashed border-rule" />
        {bottom.length ? bottom.map((l) => row(l, "bid")) : <p className="px-2 py-1 text-paper-3">No bids yet.</p>}
      </div>
    </div>
  );
}

/**
 * The pre-market is an opening auction: buys on both sides rest until it ends, then everyone who
 * crosses fills at one price. The market goes live only if that matches the creator's minimum.
 */
function Auction({ take, book }: { take: Take; book: BookView | null }) {
  const min = book?.minTotal ?? take.book.minTotal;
  const matched = (book?.indicative?.volume ?? 0) / 1e6;
  const at = book?.indicative ? book.indicative.yesPriceBps / 10_000 : null;
  const backAt = at === null ? null : take.creatorSide === "yes" ? at : 1 - at;
  return (
    <div className="mt-6 border-t border-rule pt-4">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-paper-3">To go live</span>
        <span className="num text-paper-2">{matched >= min ? "ready to go live" : `${musdc(matched)} of ${musdc(min)} matched`}</span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-rule">
        <div className="h-full rounded-full bg-paper-2" style={{ width: `${Math.min(100, min > 0 ? (matched / min) * 100 : 100)}%` }} />
      </div>
      {backAt !== null && <p className="num mt-2 text-xs text-paper-2">If it ended now: Back at {cents(backAt)}, Fade at {cents(1 - backAt)}.</p>}
      <p className="mt-2 text-xs leading-relaxed text-paper-3">
        Pre-market orders rest until the pre-market ends. Then one opening price is set where the most backing meets the most fading, and
        everyone whose limit crosses it fills at that price, with no fee. If less than {musdc(min)} matches, nothing fills and no money moves.
      </p>
    </div>
  );
}

function Claims({ take, ex, busy, run }: { take: Take; ex: Ex; busy: boolean; run: Run }) {
  const w = useWallet();
  const creatorRight = take.resolution?.outcome === take.creatorSide;
  const winning = ex.holdings ? (take.resolution?.outcome === "yes" ? ex.holdings.yes : ex.holdings.no) : 0;
  const losing = ex.holdings ? (take.resolution?.outcome === "yes" ? ex.holdings.no : ex.holdings.yes) : 0;
  const settled = take.book.phase === "resolved";
  const isCreator = !!w.publicKey && !!take.book.creator && take.book.creator.equals(w.publicKey);
  return (
    <div className="mt-6 space-y-3">
      <p className={`font-serif text-3xl italic ${creatorRight ? "text-back" : "text-fade"}`}>{creatorRight ? "Backers win." : "Faders win."}</p>
      {settled && winning + losing > 0 && (
        <button
          disabled={busy || !ex.canSign}
          onClick={() => run("Claimed into your exchange balance", ex.redeem, winText(take))}
          className="w-full rounded-[2px] bg-paper py-3 text-sm font-semibold text-ink disabled:opacity-40"
        >
          {winning > 0 ? `Claim ${musdc(winning)}${take.book.winnersCut > 0 ? " plus your pre-market bonus" : ""}` : "Clear your losing shares"}
        </button>
      )}
      {settled && isCreator && take.book.creatorCut > 0 && (
        <button disabled={busy} onClick={() => run("Creator fee claimed", ex.claimCreatorFee)} className="w-full rounded-[2px] border border-paper-3 py-3 text-sm font-semibold disabled:opacity-40">
          Claim your creator fee: {musdc(take.book.creatorCut)}
        </button>
      )}
      {!settled && <p className="text-xs text-paper-3">Settling the market on chain; claims open in a few seconds.</p>}
    </div>
  );
}

function VoidClaim({ ex, busy, run }: { ex: Ex; busy: boolean; run: Run }) {
  const shares = (ex.holdings?.yes ?? 0) + (ex.holdings?.no ?? 0);
  return (
    <div className="mt-6 space-y-3">
      <p className="text-sm text-paper-2">No usable price at the deadline, so the market is void: every share, Back or Fade, pays 0.50 mUSDC.</p>
      {shares > 0 && (
        <button disabled={busy || !ex.canSign} onClick={() => run("Claimed into your exchange balance", ex.redeem)} className="w-full rounded-[2px] border border-paper-3 py-3 text-sm font-semibold disabled:opacity-40">
          Claim {musdc(shares / 2)}
        </button>
      )}
    </div>
  );
}

/** Why a market never opened. Nothing was settled, so nobody has anything to reclaim. */
function NotOpened({ take, book }: { take: Take; book: BookView | null }) {
  const reason =
    take.phase === "cancelled"
      ? "It was cancelled during the pre-market."
      : `The opening auction matched less than the creator's ${musdc(book?.minTotal ?? take.book.minTotal)} minimum to go live.`;
  return <p className="mt-6 text-xs leading-relaxed text-paper-3">This market never opened for trading. {reason} No order filled, so no money moved: your mUSDC is still in your exchange balance.</p>;
}

/** mUSDC moves between the wallet and the exchange once; trading itself needs no transactions. */
function Funds({ ex, walletUsdc, busy, run }: { ex: Ex; walletUsdc: number; busy: boolean; run: Run }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("50");
  const a = Number(amount);
  const bal = ex.holdings?.balance ?? 0;
  const empty = useMemo(() => ex.holdings !== null && bal === 0, [ex.holdings, bal]);
  return (
    <div className="mt-6 border-t border-rule pt-4">
      <div className="flex items-baseline justify-between">
        <span className="label">Exchange balance</span>
        <button onClick={() => setOpen((o) => !o)} className="num text-xs text-paper-2 underline decoration-rule underline-offset-2 hover:text-paper">
          {musdc(bal)} · {open ? "close" : "deposit / withdraw"}
        </button>
      </div>
      {empty && !open && <p className="mt-2 text-xs text-paper-3">Deposit mUSDC once; after that every order is just a signature.</p>}
      {open && (
        <div className="mt-3 space-y-2">
          <Field label="Amount" value={amount} onChange={setAmount} unit="mUSDC" />
          <div className="grid grid-cols-2 gap-2">
            <button
              disabled={busy || !(a > 0) || a > walletUsdc || !ex.canSign}
              onClick={() => run(`Deposited ${musdc(a)}`, () => ex.deposit(a))}
              className="rounded-[2px] bg-paper py-2 text-xs font-semibold text-ink disabled:opacity-40"
            >
              Deposit
            </button>
            <button
              disabled={busy || !(a > 0) || a > bal || !ex.canSign}
              onClick={() => run(`Withdrew ${musdc(a)}`, () => ex.withdraw(a))}
              className="rounded-[2px] border border-paper-3 py-2 text-xs font-semibold disabled:opacity-40"
            >
              Withdraw
            </button>
          </div>
          <p className="num text-xs text-paper-3">In your wallet: {musdc(walletUsdc)}</p>
        </div>
      )}
    </div>
  );
}

function Row({ k, v, hint, tone }: { k: string; v: string; hint?: string; tone?: "back" | "fade" }) {
  return (
    <div className="flex justify-between gap-4" title={hint}>
      <dt className="text-paper-3">{k}</dt>
      <dd className={tone === "back" ? "text-back" : tone === "fade" ? "text-fade" : "text-paper"}>{v}</dd>
    </div>
  );
}
