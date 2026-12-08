"use client";
import { marketPath } from "@/lib/market-path";
import { Info } from "@/components/info";
import { useConnectWallet } from "./connect-wallet";
import { TraderLabel } from "./trader-label";
import { TermsCheck } from "./terms-check";
import { useTerms } from "@/lib/terms";
import { sideText } from "@/lib/market-text";
import { useMemo, useState } from "react";
import { betOddsBps, mapAnchorError, type SwapDirection } from "@pm-amm/sdk";
import { explorer } from "@/lib/chain";
import { fullTime, musdc, pct, usd } from "@/lib/format";
import { formatOdds, useOddsFormat } from "@/lib/prefs";
import { usePosition } from "@/lib/position";
import { minOutput, quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";
import { backOdds, sideFor, type Take } from "@/lib/takes";
import { useWallet } from "@/lib/wallet";
import { recordTail } from "@/lib/notes";
import { LOW } from "@/lib/pm-amm/devnet";
import { OddsBar } from "./odds-bar";
import { ShareLink } from "./share-link";
import { tradeText, winText } from "@/lib/share";

type Action = "back" | "fade";
const CHIPS = [5, 10, 25, 50];

export function Slip({
  take,
  onDone,
  initialAction = "back",
  initialAmount = "10",
  tailOf,
}: {
  take: Take;
  onDone: () => void;
  initialAction?: Action;
  initialAmount?: string;
  /** Wallet whose bet this slip copies, from a Tail link. */
  tailOf?: string;
}) {
  const wallet = useWallet();
  const connectWallet = useConnectWallet();
  const { pos, refresh: refreshPos } = usePosition(take, wallet.publicKey);
  const [action, setAction] = useState<Action>(initialAction);
  const [amount, setAmount] = useState(initialAmount);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string; sig?: string; share?: string } | null>(null);
  // The first trade in a browser needs the Terms ticked; after that the checkbox is gone.
  const terms = useTerms();
  const [agreed, setAgreed] = useState(false);
  // Only the first trade placed from a Tail link is a tail; later trades in this slip are the user's own.
  const [tailing, setTailing] = useState(tailOf ?? null);

  const amt = Number(amount);
  const valid = Number.isFinite(amt) && amt >= 1 && (wallet.balances?.usdc ?? 0) >= amt;
  const side = sideFor(take, action);
  const odds = backOdds(take);
  const [format] = useOddsFormat();

  const run = async (label: string, fn: () => Promise<string>, share?: string, trade = false) => {
    setBusy(true);
    setResult(null);
    let sig: string;
    try {
      sig = await fn();
    } catch (e) {
      const m = mapAnchorError(e);
      const raw = String((e as Error).message ?? e).split("\n")[0];
      // fetch() failing outright ("Failed to fetch" in Chrome, "Load failed" in Safari, "NetworkError"
      // in Firefox) means the request never got an answer: it may or may not have reached the chain.
      const offline = /failed to fetch|load failed|networkerror/i.test(raw);
      setResult({
        ok: false,
        msg: m
          ? `${m.name}${m.msg ? `: ${m.msg}` : ""}`
          : offline
            ? "Could not reach the network. Check your connection, then look at Activity before trying again: if your wallet sent it, it may have gone through."
            : raw,
      });
      setBusy(false);
      return;
    }
    // The transaction landed. A failed refresh must not turn that into an error and invite a retry.
    setResult({ ok: true, msg: label, sig, share });
    const me = wallet.publicKey?.toBase58();
    if (trade && tailing && me && tailing !== me) {
      recordTail(me, sig, tailing);
      setTailing(null);
    }
    setBusy(false);
    await Promise.allSettled([wallet.refresh(), refreshPos()]);
    onDone();
    // RPC nodes behind a load balancer can lag the confirming node by a slot or two.
    setTimeout(onDone, 2500);
  };

  // Live market quote for buying the chosen side.
  const quote = useMemo(() => {
    if (take.phase !== "live" || !take.market || !valid) return null;
    const dir: SwapDirection = side === "yes" ? "usdcToYes" : "usdcToNo";
    const raw = Math.floor(amt * 1e6);
    try {
      return { dir, raw, q: quoteSwap(take.market, dir, raw) };
    } catch {
      return null;
    }
  }, [take.phase, take.market, valid, side, amt]);

  // Challenge-phase estimate: your share of the pot if your side wins and nobody trades the AMM.
  const challengeWin = useMemo(() => {
    if (!valid) return null;
    const mine = action === "back" ? take.backTotal : take.fadeTotal;
    const pot = take.backTotal + take.fadeTotal + amt;
    return (amt / (mine + amt)) * pot;
  }, [valid, action, take.backTotal, take.fadeTotal, amt]);

  const client = wallet.client;
  const ready = wallet.status === "ready" && client;

  return (
    <div className="slip p-5">
      <div className="flex items-baseline justify-between">
        <span className="label flex items-center">
          Trade
          <Info>
            <b className="text-back">Back</b> if you think the creator is right, <b className="text-fade">Fade</b> if you think they are wrong. In the
            pre-market you place an order; once live you buy shares that pay 1 mUSDC each if your side wins, and you can sell them before trading stops.
          </Info>
        </span>
        <span className="num text-xs text-paper-3">vol {musdc(take.backTotal + take.fadeTotal)}</span>
      </div>
      <div className="mt-4">
        <OddsBar back={odds} />
      </div>

      {tailing && (take.phase === "challenge" || take.phase === "live") && (
        <p className="mt-4 rounded-[3px] border border-rule bg-ink-3 px-3 py-2 text-xs text-paper-2">
          Tailing <TraderLabel wallet={tailing} avatar={false} />: {initialAction === "back" ? "Back" : "Fade"} {initialAmount} mUSDC. Change the side or size
          before you place it.
        </p>
      )}
      {(take.phase === "challenge" || take.phase === "live") && (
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
                {a === "back" ? "Back" : "Fade"}{odds !== null && ` ${formatOdds(a === "back" ? odds : 1 - odds, format)}`}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-paper-3">
            {action === "back" ? "You agree" : "You disagree"}: {sideText(take, side)}.
          </p>

          <label className="mt-5 block">
            <span className="label">Amount</span>
            <div className="mt-2 flex items-center rounded-[2px] border border-rule bg-ink focus-within:border-paper-3">
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                className="num w-full bg-transparent px-3 py-2.5 text-lg outline-none"
              />
              <span className="num pr-3 text-xs text-paper-3">mUSDC</span>
            </div>
          </label>
          <div className="mt-2 flex gap-2">
            {CHIPS.map((c) => (
              <button key={c} onClick={() => setAmount(String(c))} className="num rounded-[2px] border border-rule px-2 py-1 text-xs text-paper-2 hover:border-paper-3">
                {c}
              </button>
            ))}
          </div>

          <dl className="num mt-5 space-y-1.5 text-xs">
            {take.phase === "challenge" && challengeWin !== null && (
              <Row k="If you're right" v={`up to ${musdc(challengeWin)}`} hint="Your share of the pre-market pool, before trading on the live market." />
            )}
            {take.phase === "live" && quote && (
              <>
                <Row k="You get" v={`${(quote.q.out / 1e6).toFixed(2)} shares`} />
                <Row k="Pays if right" v={musdc(quote.q.out / 1e6)} hint="Each winning share pays exactly 1 mUSDC. Losing shares pay nothing." />
                <Row k="Fee (2%)" v={musdc(quote.q.fee / 1e6)} hint="Every live trade pays 2%. Half goes to pm-AMM, the protocol that runs the market; the other half stays in this market for its pre-market winners." />
              </>
            )}
          </dl>

          {wallet.status === "none" ? (
            <button
              onClick={connectWallet}
              className="mt-5 w-full rounded-[2px] bg-paper py-3 text-sm font-semibold text-ink"
            >
              Connect wallet to trade
            </button>
          ) : (
            <>
            {wallet.status === "ready" && wallet.balances && (wallet.balances.usdc < LOW.usdc || wallet.balances.sol < LOW.sol) && <TopUp />}
            {!terms.accepted && <TermsCheck checked={agreed} onChange={setAgreed} />}
            <button
              disabled={!ready || !valid || busy || (take.phase === "live" && !quote) || (!terms.accepted && !agreed)}
              onClick={() => {
                if (!terms.accepted) terms.accept();
                return take.phase === "challenge"
                  ? run(`Placed ${amt} on ${action}`, () => client!.send.betCommit(take.betVault, side, amt), tradeText(take, action, amt), true)
                  : run(`Bought ${action}`, () => client!.send.swap(take.vault.market, quote!.dir, quote!.raw, minOutput(quote!.q)), tradeText(take, action, amt), true);
              }}
              className={`mt-5 w-full rounded-[2px] py-3 text-sm font-semibold transition-opacity duration-150 disabled:opacity-40 ${
                action === "back" ? "bg-back text-on-accent" : "bg-fade text-on-accent"
              }`}
            >
              {busy ? "Signing…" : !ready ? (wallet.status === "error" ? "Wallet not ready" : "Setting up wallet…") : !valid ? (amt > (wallet.balances?.usdc ?? 0) ? "Not enough mUSDC" : "Enter at least 1") : action === "back" ? `Back with ${amt}` : `Fade with ${amt}`}
            </button>
            </>
          )}
          {wallet.status === "none" && (
            <p className="mt-2 text-xs leading-relaxed text-paper-3">
              {wallet.canLogin ? "Connect a wallet to trade, or create one with your X account and get test mUSDC." : "Connect a browser wallet set to devnet to trade."}
            </p>
          )}
          {take.phase === "challenge" && <MinimumToGoLive take={take} />}
        </>
      )}

      {(take.phase === "launching" || take.phase === "observing" || take.phase === "resolving") && (
        <p className="mt-6 text-sm text-paper-2">
          {take.phase === "launching" && "Pre-market ended. Opening the live market."}
          {take.phase === "observing" && "Trading is closed while the resolution price is measured."}
          {take.phase === "resolving" && "Deadline passed. Waiting for the final price, then the market resolves."}
        </p>
      )}

      {take.phase === "resolved" && (
        <Claims take={take} pos={pos} busy={busy} onClaim={run} />
      )}

      {take.phase === "void" && pos?.hasBetPosition && (
        <VoidRefund take={take} busy={busy} onClaim={run} stake={pos.backStake + pos.fadeStake} />
      )}

      {(take.phase === "refunded" || take.phase === "cancelled") && <NotOpened take={take} />}

      {(take.phase === "refunded" || take.phase === "cancelled") && pos?.hasBetPosition && (
        <button
          disabled={!ready || busy || Date.now() / 1000 < take.commitEndTs}
          onClick={() => run("Refunded", () => client!.send.refundBet(take.betVault))}
          className="mt-6 w-full rounded-[2px] border border-paper-3 py-3 text-sm font-semibold disabled:opacity-40"
        >
          {/* pm-AMM refunds only once the pre-market is over, so a cancelled market waits for it. */}
          {Date.now() / 1000 < take.commitEndTs ? `Refund opens ${fullTime(take.commitEndTs)}` : `Reclaim ${musdc(pos.backStake + pos.fadeStake)}`}
        </button>
      )}

      {pos && (pos.backStake + pos.fadeStake + pos.backShares + pos.fadeShares > 0) && (
        <div className="mt-6 border-t border-rule pt-4">
          <span className="label">Your position</span>
          <dl className="num mt-2 space-y-1.5 text-xs">
            {pos.backStake > 0 && <Row k="Backed (pre-market)" v={musdc(pos.backStake)} tone="back" />}
            {pos.fadeStake > 0 && <Row k="Faded (pre-market)" v={musdc(pos.fadeStake)} tone="fade" />}
            {pos.backShares > 0 && <Row k="Back shares" v={pos.backShares.toFixed(2)} tone="back" />}
            {pos.fadeShares > 0 && <Row k="Fade shares" v={pos.fadeShares.toFixed(2)} tone="fade" />}
          </dl>
        </div>
      )}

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
              <ShareLink text={result.share} path={marketPath(take)} label="Share on X" className="text-back underline underline-offset-2" />
            </>
          )}
        </p>
      )}
      {odds !== null && take.phase === "live" && (
        <p className="mt-4 text-xs text-paper-3">Market says {pct(odds)} the creator is right.</p>
      )}
    </div>
  );
}

function Claims({
  take,
  pos,
  busy,
  onClaim,
}: {
  take: Take;
  pos: ReturnType<typeof usePosition>["pos"];
  busy: boolean;
  onClaim: (label: string, fn: () => Promise<string>, share?: string) => void;
}) {
  const { client } = useWallet();
  const creatorRight = take.resolution?.outcome === take.creatorSide;
  const wonStake = pos ? (creatorRight ? pos.backStake : pos.fadeStake) : 0;
  const wonShares = pos ? (creatorRight ? pos.backShares : pos.fadeShares) : 0;
  return (
    <div className="mt-6 space-y-3">
      <p className={`font-serif text-3xl italic ${creatorRight ? "text-back" : "text-fade"}`}>
        {creatorRight ? "Backers win." : "Faders win."}
      </p>
      {pos?.hasBetPosition && wonStake > 0 && take.vault.settled && (
        <button
          disabled={busy || !client}
          onClick={() => onClaim("Claimed your winnings", () => client!.send.claimBet(take.betVault), winText(take))}
          className="w-full rounded-[2px] bg-paper py-3 text-sm font-semibold text-ink disabled:opacity-40"
        >
          Claim your winnings
        </button>
      )}
      {wonShares > 0 && take.market?.resolved && (
        <button
          disabled={busy || !client}
          onClick={() => onClaim("Claimed market winnings", () => client!.send.claimWinnings(take.vault.market), winText(take))}
          className="w-full rounded-[2px] border border-paper-3 py-3 text-sm font-semibold disabled:opacity-40"
        >
          Claim {musdc(wonShares)} from the market
        </button>
      )}
    </div>
  );
}

/** A void take: no usable price. Challengers get their stake back once the vault's grace period ends. */
/**
 * Shown when the wallet holds no test mUSDC: funding normally happens on connect, but the faucet
 * allows one claim per wallet per hour and can be down, so say why and offer to try again.
 */
function TopUp() {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="mt-5 rounded-[2px] border border-rule bg-ink p-3">
      <p className="text-xs leading-relaxed text-paper-2">
        {(wallet.balances?.usdc ?? 0) < LOW.usdc ? "This wallet is low on test mUSDC." : "This wallet has no SOL to pay transaction fees."} Both are free on
        Solana devnet{wallet.error ? `; the automatic top-up said: ${wallet.error}` : ""}.
      </p>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setNote((await wallet.fund()) ?? null);
          setBusy(false);
        }}
        className="mt-3 w-full rounded-[2px] bg-paper py-2 text-xs font-semibold text-ink disabled:opacity-40"
      >
        {busy ? "Requesting…" : (wallet.balances?.usdc ?? 0) < LOW.usdc ? "Get 1,000 test mUSDC" : "Get fee SOL"}
      </button>
      {note && <p className="num mt-2 text-xs text-fade">{note}</p>}
    </div>
  );
}

function VoidRefund({
  take,
  busy,
  stake,
  onClaim,
}: {
  take: Take;
  busy: boolean;
  stake: number;
  onClaim: (label: string, fn: () => Promise<string>) => void;
}) {
  const { client } = useWallet();
  const opensAt = take.vault.marketEndTs.toNumber() + take.vault.voidGraceSecs.toNumber();
  const open = Math.floor(Date.now() / 1000) >= opensAt;
  return (
    <div className="mt-6 space-y-3">
      <p className="text-sm text-paper-2">
        No usable price at the deadline. Pre-market orders are refunded pro-rata, so you may get back a little less than
        you put in if the market moved. Live-market shares are not refunded.
      </p>
      <button
        disabled={busy || !open || !client}
        onClick={() =>
          onClaim("Refunded", async () => {
            // Anyone may void once the grace period is over; the keeper usually has already, so
            // read the vault fresh rather than trusting the last poll.
            if (!(await client!.fetchBetVault(take.betVault))?.voided) await client!.send.voidBetVault(take.betVault);
            return client!.send.claimBet(take.betVault);
          })
        }
        className="w-full rounded-[2px] border border-paper-3 py-3 text-sm font-semibold disabled:opacity-40"
      >
        {open ? `Reclaim your share of the ${musdc(stake)} you put in` : `Refunds open ${fullTime(opensAt)}`}
      </button>
    </div>
  );
}

function Row({ k, v, hint, tone }: { k: string; v: string; hint?: string; tone?: "back" | "fade" }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="flex items-center text-paper-3">
        {k}
        {hint && <Info>{hint}</Info>}
      </dt>
      <dd className={tone === "back" ? "text-back" : tone === "fade" ? "text-fade" : "text-paper"}>{v}</dd>
    </div>
  );
}

/**
 * How far the pre-market is from launching. The keeper launches only with the market's minimum
 * (the vault's min_total), orders on both sides and opening odds within 1% to 99%, the same rule
 * pm-AMM enforces; otherwise every order is refunded.
 */
function MinimumToGoLive({ take }: { take: Take }) {
  const min = Number(take.vault.minTotal.toString()) / 1e6;
  const total = take.backTotal + take.fadeTotal;
  const yes = Number(take.vault.yesTotal.toString());
  const no = Number(take.vault.noTotal.toString());
  const odds = yes > 0 && no > 0 ? betOddsBps(yes, no) : 0;
  const status =
    total < min ? `${musdc(total)} of ${musdc(min)}` : yes === 0 || no === 0 ? "needs orders on both sides" : odds < 100 || odds > 9900 ? "too one-sided to open" : "ready to go live";
  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-paper-3">To go live</span>
        <span className="num text-paper-2">
          {status}
        </span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-rule">
        <div className="h-full rounded-full bg-paper-2" style={{ width: `${Math.min(100, min > 0 ? (total / min) * 100 : 100)}%` }} />
      </div>
      <p className="mt-2 text-xs leading-relaxed text-paper-3">
        Pre-market orders set the opening odds. The market goes live only if they reach {musdc(min)} with orders on both sides
        and neither side holds more than 99% of the money; otherwise everyone is refunded in full.
      </p>
    </div>
  );
}

/** Why a market never opened for trading, for everyone who lands on it afterwards. */
function NotOpened({ take }: { take: Take }) {
  const min = Number(take.vault.minTotal.toString()) / 1e6;
  const total = take.backTotal + take.fadeTotal;
  const reason =
    take.phase === "cancelled"
      ? "It was cancelled during the pre-market."
      : total < min
        ? `The pre-market collected ${musdc(total)}, short of the market's ${musdc(min)} minimum to go live.`
        : take.backTotal === 0 || take.fadeTotal === 0
          ? "One side had no orders when the pre-market ended."
          : "The pre-market was too one-sided to open (odds outside 1% to 99%).";
  return (
    <p className="mt-3 text-xs leading-relaxed text-paper-3">
      This market never opened for trading. {reason} Every pre-market order is refunded in full.
    </p>
  );
}
