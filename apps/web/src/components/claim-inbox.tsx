"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { claimAll, claimsFor, sendClaim, type Claim } from "@/lib/claims";
import { musdc, shortTime, usd } from "@/lib/format";
import { useLive } from "@/lib/live";
import { fetchPositions } from "@/lib/position";
import { fetchTakes, questionOf, type Take } from "@/lib/takes";
import { exchangeProgram } from "@/lib/exchange";
import { useWallet } from "@/lib/wallet";

const CLOSED = ["resolved", "refunded", "cancelled", "void"];
const SEEN_KEY = "vouch-claims-seen";
const keyOf = (c: Claim) => `${c.take.id}:${c.kind}`;

/** No later on-chain step can create a new payout on this market (see claimsFor). */
function isFinal(t: Take): boolean {
  if (t.phase === "refunded" || t.phase === "cancelled") return true;
  return t.book.phase === "resolved" || t.book.phase === "void";
}

// Which payouts this browser has already announced, so a reload does not pop them up again.
function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function writeSeen(s: Set<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200)));
  } catch {
    // Private mode: announcements may repeat, nothing else breaks.
  }
}

/**
 * "You won, claim it" for browser wallets: what the connected wallet can collect, checked when a
 * market closes (live updates) and every two minutes. A payout that appears pops up once; the
 * header badge keeps the total until it is claimed. The built-in wallet signs without a prompt, so
 * AutoClaim collects for it and shows its own notice instead.
 */
export function ClaimInbox() {
  const wallet = useWallet();
  const owner = wallet.kind === "browser" && wallet.status === "ready" ? wallet.publicKey : null;
  const ownerKey = owner?.toBase58() ?? null;
  const [claims, setClaims] = useState<Claim[]>([]);
  const [fresh, setFresh] = useState<Claim[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // The wallet a check is running for, and whether another check was asked for meanwhile.
  const running = useRef<string | null>(null);
  const again = useRef(false);
  const current = useRef(ownerKey);
  current.current = ownerKey;
  // Final markets that owed this wallet nothing at the last check: their updates cannot pay it.
  const knownClosed = useRef(new Set<number>());
  const ref = useRef<HTMLDivElement>(null);

  const check = useCallback(async () => {
    if (!owner || !ownerKey) return;
    if (running.current === ownerKey) {
      again.current = true;
      return;
    }
    running.current = ownerKey;
    try {
      do {
        again.current = false;
        const closed = (await fetchTakes()).filter((t) => CLOSED.includes(t.phase));
        const positions = closed.length ? await fetchPositions(closed, owner) : new Map();
        const due = closed.flatMap((t) => (positions.get(t.id) ? claimsFor(t, positions.get(t.id)!, owner) : [])).filter((c) => c.amount > 0);
        // The wallet changed while this ran: its result belongs to the old wallet.
        if (current.current !== ownerKey) return;
        // A market can still create a payout until it is final (settled, voided, refund open). Once
        // it is final and owes this wallet nothing (it lost, or already claimed), updates on it can
        // be ignored; a losing stake never reaches zero, so holdings alone cannot decide this.
        const owed = new Set(due.map((c) => c.take.id));
        const holdsNothing = (id: number) => {
          const p = positions.get(id);
          return !p || p.backStake + p.fadeStake + p.backShares + p.fadeShares === 0;
        };
        knownClosed.current = new Set(closed.filter((t) => holdsNothing(t.id) || (isFinal(t) && !owed.has(t.id))).map((t) => t.id));
        setClaims(due);
        const seen = readSeen();
        const unseen = due.filter((c) => !seen.has(`${ownerKey}:${keyOf(c)}`));
        if (unseen.length) {
          setFresh(unseen);
          unseen.forEach((c) => seen.add(`${ownerKey}:${keyOf(c)}`));
          writeSeen(seen);
        }
      } while (again.current && current.current === ownerKey);
    } catch {
      // RPC or API hiccup: the next check tries again.
    } finally {
      if (running.current === ownerKey) running.current = null;
    }
  }, [ownerKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setClaims([]);
    setFresh([]);
    knownClosed.current = new Set();
    if (!owner) return;
    check();
    const t = setInterval(() => document.visibilityState === "visible" && check(), 120_000);
    return () => clearInterval(t);
  }, [check]); // eslint-disable-line react-hooks/exhaustive-deps

  // A market resolving, refunding or voiding is what creates a payout; check right after one does.
  // Updates for final markets that owe this wallet nothing (someone else claiming) are ignored.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLive(owner ? "markets" : null, (m) => {
    const { status, takeId } = m as { status?: string; takeId?: number };
    if (!status || status === "open" || (takeId !== undefined && knownClosed.current.has(takeId))) return;
    pending.current ??= setTimeout(() => {
      pending.current = null;
      check();
    }, 1500);
  });

  useEffect(() => {
    if (!fresh.length) return;
    const t = setTimeout(() => setFresh([]), 12_000);
    return () => clearTimeout(t);
  }, [fresh]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const claim = async (list: Claim[]) => {
    if (!exchangeProgram(wallet) || !wallet.publicKey) return;
    setBusy(list.length === 1 ? keyOf(list[0]) : "all");
    setNote(null);
    try {
      if (list.length === 1) {
        await sendClaim(exchangeProgram(wallet)!, wallet.publicKey!, list[0]);
        setNote(`Claimed ${musdc(list[0].amount)}`);
      } else {
        const { paid, failed } = await claimAll(exchangeProgram(wallet)!, wallet.publicKey!, list);
        setNote(failed ? `Claimed ${musdc(paid)}; ${failed} did not go through, try again` : `Claimed ${musdc(paid)}`);
      }
      wallet.refresh();
      await check();
    } catch (e) {
      setNote((e as Error).message.split("\n")[0]);
    } finally {
      setBusy(null);
    }
  };

  if (!owner || !claims.length) return null;
  const total = claims.reduce((n, c) => n + c.amount, 0);
  const won = fresh.filter((c) => c.kind === "redeem" || c.kind === "creator");

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`${claims.length} payouts to claim`}
        className="num flex items-center gap-1.5 rounded-[3px] border border-up/40 bg-up/10 px-2.5 py-1.5 text-xs text-up hover:bg-up/15"
      >
        <span className="size-1.5 rounded-full bg-up" />
        {musdc(total)} to claim
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 rounded-[8px] border border-rule bg-ink-2 p-4 text-sm shadow-[0_12px_32px_rgba(0,0,0,0.25)]">
          <p className="label">Waiting for you</p>
          <ul className="mt-3 divide-y divide-rule">
            {claims.map((c) => (
              <li key={keyOf(c)} className="flex items-center justify-between gap-3 py-2.5">
                <Link href={`/take/${c.take.id}`} onClick={() => setOpen(false)} className="min-w-0">
                  <p className="truncate text-xs text-paper">{questionOf(c.take, usd, shortTime)}</p>
                  <p className="num text-[11px] text-paper-3">
                    {c.kind === "creator" ? "creator fee" : "winnings"} · {musdc(c.amount)}
                  </p>
                </Link>
                <button
                  disabled={!!busy || !wallet.provider}
                  onClick={() => claim([c])}
                  className="shrink-0 rounded-[3px] bg-paper px-2.5 py-1 text-xs font-semibold text-ink disabled:opacity-40"
                >
                  {busy === keyOf(c) ? "…" : "Claim"}
                </button>
              </li>
            ))}
          </ul>
          {claims.length > 1 && (
            <button
              disabled={!!busy || !wallet.provider}
              onClick={() => claim(claims)}
              className="mt-3 w-full rounded-[3px] border border-rule py-2 text-xs text-paper hover:border-paper-3 disabled:opacity-40"
            >
              {busy === "all" ? "Claiming…" : `Claim all (${musdc(total)})`}
            </button>
          )}
          <p className="mt-3 text-[11px] text-paper-3">Your wallet asks you to approve each claim.</p>
          {note && <p className="num mt-2 text-xs text-paper-2">{note}</p>}
        </div>
      )}

      {fresh.length > 0 && !open && (
        <div role="status" className="card fixed bottom-4 right-4 z-40 max-w-xs p-4 shadow-lg">
          <p className="text-sm text-paper">
            {won.length ? "You won " : "Refund ready: "}
            <span className="num text-up">{musdc(fresh.reduce((n, c) => n + c.amount, 0))}</span>
          </p>
          <p className="mt-1 truncate text-xs text-paper-3">{questionOf(fresh[0].take, usd, shortTime)}</p>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                setFresh([]);
                setOpen(true);
              }}
              className="rounded-[3px] bg-paper px-3 py-1.5 text-xs font-semibold text-ink"
            >
              Claim it
            </button>
            <button onClick={() => setFresh([])} className="rounded-[3px] px-3 py-1.5 text-xs text-paper-3 hover:text-paper">
              Later
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
