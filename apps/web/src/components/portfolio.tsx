"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTakes } from "@/lib/use-takes";
import { useWallet } from "@/lib/wallet";
import { fetchPositions, type Position } from "@/lib/position";
import { fetchFlows, markValue, type Flow } from "@/lib/portfolio";
import { questionOf, type Take } from "@/lib/takes";
import { musdc, shortTime, signed, usd } from "@/lib/format";
import { claimAll, claimsFor } from "@/lib/claims";
import { AssetBadge } from "./asset-badge";
import { PhaseLine } from "./phase";
import { PnlChart } from "./pnl-chart";

export interface Row {
  take: Take;
  pos: Position;
  flow: Flow;
  value: number;
  estimate: boolean;
  pnl: number;
  open: boolean;
}

const OPEN = ["challenge", "launching", "live", "observing", "resolving"];

export function Portfolio() {
  const { takes } = useTakes();
  const wallet = useWallet();
  const { publicKey } = wallet;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<"open" | "closed">("open");

  // Odds are in the key so open positions are re-marked as the market moves (polled every 15s).
  const key = takes
    ?.map((t) => `${t.id}:${t.phase}:${t.vault.commitCount}:${t.vault.settled}:${t.marketState?.price.toFixed(3) ?? ""}`)
    .join(",");
  useEffect(() => {
    if (!takes || !publicKey) return;
    let live = true;
    Promise.all([fetchPositions(takes, publicKey), fetchFlows(takes, publicKey)])
      .then(([byId, flows]) => {
        if (!live) return;
        setError(null);
        setRows(
          takes.flatMap((take) => {
            const pos = byId.get(take.id)!;
            const flow = flows.get(take.id) ?? { spent: 0, received: 0, txs: 0, lastTs: 0 };
            const held = pos.backStake + pos.fadeStake + pos.backShares + pos.fadeShares > 0;
            if (!held && flow.txs === 0) return [];
            const { value, estimate } = held ? markValue(take, pos) : { value: 0, estimate: false };
            return [{ take, pos, flow, value, estimate, pnl: flow.received + value - flow.spent, open: OPEN.includes(take.phase) }];
          }),
        );
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [key, publicKey?.toBase58(), attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = rows?.filter((r) => r.open) ?? [];
  const closed = rows?.filter((r) => !r.open) ?? [];
  const value = open.reduce((s, r) => s + r.value, 0);
  const pnl = rows?.reduce((s, r) => s + r.pnl, 0) ?? 0;
  const realized = closed.reduce((s, r) => s + r.pnl, 0);
  const decided = closed.filter((r) => r.take.resolution);
  const wins = decided.filter((r) => r.pnl > 0).length;
  const shown = tab === "open" ? open : closed;
  const due = rows?.flatMap((r) => claimsFor(r.take, r.pos)) ?? [];

  if (wallet.status === "none") {
    return (
      <div className="max-w-xl">
        <p className="text-sm leading-relaxed text-paper-2">
          {wallet.canLogin
            ? "Log in with X to get a devnet wallet with test mUSDC, or connect your own wallet from the menu at the top. Your positions show up here."
            : "Connect a browser wallet from the menu at the top to see your positions here."}
        </p>
        {wallet.canLogin && (
          <button onClick={wallet.login} className="mt-4 rounded-[4px] bg-paper px-4 py-2 text-sm font-semibold text-ink">
            Log in to trade
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule md:grid-cols-4">
        <Tile k="Cash" v={wallet.balances ? musdc(wallet.balances.usdc) : "…"} />
        <Tile k="Open positions" v={rows ? musdc(value) : "…"} hint={open.some((r) => r.estimate) ? "marked at current odds" : undefined} />
        <Tile k="Total P&L" v={rows ? `${signed(pnl)}` : "…"} tone={rows ? (pnl >= 0 ? "up" : "down") : undefined} hint="mUSDC, open positions marked to market" />
        <Tile k="Realised P&L" v={rows ? signed(realized) : "…"} tone={rows ? (realized >= 0 ? "up" : "down") : undefined} hint={decided.length ? `${wins} of ${decided.length} resolved markets won` : "no resolved markets yet"} />
      </div>

      {due.length > 0 && <ClaimAll due={due} onDone={() => setAttempt((n) => n + 1)} />}

      {rows && <PnlChart rows={rows} total={pnl} />}

      <div className="mt-10 flex gap-2">
        {(["open", "closed"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full border px-3 py-1.5 text-xs ${tab === t ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`}
          >
            {t === "open" ? "Open" : "Closed"} <span className="num opacity-60">{rows ? (t === "open" ? open.length : closed.length) : ""}</span>
          </button>
        ))}
      </div>

      {error && !rows ? (
        <p className="num mt-6 text-sm text-fade">
          Could not load your positions: {error}.{" "}
          <button onClick={() => setAttempt((n) => n + 1)} className="underline underline-offset-2">Retry</button>
        </p>
      ) : !rows ? (
        <p className="label mt-6">Reading your wallet history…</p>
      ) : shown.length === 0 ? (
        <p className="mt-6 text-sm text-paper-2">
          {tab === "open" ? "No open positions. " : "Nothing closed yet. "}
          <Link href="/markets" className="underline decoration-paper-3 underline-offset-2">Browse markets</Link>
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="label border-b border-rule text-left">
                <th className="py-2 font-normal">Market</th>
                <th className="py-2 font-normal">Position</th>
                <th className="py-2 text-right font-normal">Cost</th>
                <th className="py-2 text-right font-normal">{tab === "open" ? "Value" : "Returned"}</th>
                <th className="py-2 text-right font-normal">P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {shown.map((r) => (
                <tr key={r.take.id} className="align-top">
                  <td className="py-4 pr-4">
                    <Link href={`/take/${r.take.id}`} className="flex items-start gap-3 hover:text-paper-2">
                      <AssetBadge take={r.take} size={32} />
                      <span className="min-w-0">
                        <span className="block leading-snug">{questionOf(r.take, usd, shortTime)}</span>
                        <span className="mt-1 block"><PhaseLine take={r.take} /></span>
                      </span>
                    </Link>
                  </td>
                  <td className="num py-4 pr-4 text-xs">
                    {r.pos.backStake > 0 && <p className="text-back">Back order {musdc(r.pos.backStake)}</p>}
                    {r.pos.fadeStake > 0 && <p className="text-fade">Fade order {musdc(r.pos.fadeStake)}</p>}
                    {r.pos.backShares > 0 && <p className="text-back">{r.pos.backShares.toFixed(2)} back shares</p>}
                    {r.pos.fadeShares > 0 && <p className="text-fade">{r.pos.fadeShares.toFixed(2)} fade shares</p>}
                    {r.pos.backStake + r.pos.fadeStake + r.pos.backShares + r.pos.fadeShares === 0 && <p className="text-paper-3">claimed</p>}
                  </td>
                  <td className="num py-4 text-right">{r.flow.spent.toFixed(2)}</td>
                  <td className="num py-4 text-right">
                    {(r.flow.received + r.value).toFixed(2)}
                    {r.estimate && <span className="block text-[10px] text-paper-3">est.</span>}
                    {!r.open && r.value > 0 && (
                      <Link href={`/take/${r.take.id}`} className="block text-[10px] text-back hover:underline">
                        {musdc(r.value)} to claim
                      </Link>
                    )}
                  </td>
                  <td className={`num py-4 text-right ${r.pnl >= 0 ? "text-up" : "text-down"}`}>{signed(r.pnl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-6 max-w-2xl text-xs leading-relaxed text-paper-3">
        Cost and returns are read from this wallet&apos;s mUSDC transactions on devnet. Open positions are marked at the current odds,
        so their value moves with the market until it resolves. Amounts in mUSDC, a test dollar with no value.
      </p>
      {wallet.kind === "embedded" && <EmbeddedKey />}
    </div>
  );
}

function ClaimAll({ due, onDone }: { due: ReturnType<typeof claimsFor>; onDone: () => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const total = due.reduce((n, c) => n + c.amount, 0);
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-back/40 bg-back/10 px-4 py-3">
      <p className="text-sm">
        <span className="num text-back">{musdc(total)}</span> waiting to be claimed from {new Set(due.map((c) => c.take.id)).size} market
        {new Set(due.map((c) => c.take.id)).size > 1 ? "s" : ""}.
        <span className="text-paper-3">
          {" "}
          {wallet.kind === "embedded" ? "The built-in wallet also claims these on its own within a minute." : `Your wallet asks you to approve ${due.length} transaction${due.length > 1 ? "s" : ""}.`}
        </span>
      </p>
      <button
        disabled={busy || !wallet.client}
        onClick={async () => {
          setBusy(true);
          const { paid, failed } = await claimAll(wallet.client!, due);
          setDone(failed ? `Claimed ${musdc(paid)}; ${failed} failed, try again.` : `Claimed ${musdc(paid)}.`);
          setBusy(false);
          await wallet.refresh();
          onDone();
        }}
        className="rounded-[4px] bg-back px-4 py-2 text-sm font-semibold text-on-accent disabled:opacity-40"
      >
        {busy ? "Claiming…" : "Claim all"}
      </button>
      {done && <p className="num w-full text-xs text-paper-2">{done}</p>}
    </div>
  );
}

function Tile({ k, v, hint, tone }: { k: string; v: string; hint?: string; tone?: "up" | "down" }) {
  return (
    <div className="bg-ink-2 px-4 py-4">
      <p className="label">{k}</p>
      <p className={`num mt-2 text-xl ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-paper"}`}>{v}</p>
      {hint && <p className="mt-1 text-[11px] text-paper-3">{hint}</p>}
    </div>
  );
}

function EmbeddedKey() {
  const { publicKey, exportKey } = useWallet();
  return (
    <section className="mt-14 max-w-xl">
      <h2 className="label border-b border-rule pb-3">Built-in wallet</h2>
      <p className="mt-4 text-sm leading-relaxed text-paper-2">
        A devnet wallet that comes with your X login. Privy holds its key, not this site and not your browser storage. Export the
        key to import it into Phantom, or connect your own wallet from the menu at the top.
      </p>
      <p className="num mt-3 break-all text-xs text-paper-3">{publicKey?.toBase58()}</p>
      <button onClick={() => void exportKey()} className="mt-4 rounded-[3px] border border-rule px-3 py-2 text-xs text-paper-2 hover:border-paper-3">
        Export key
      </button>
    </section>
  );
}
