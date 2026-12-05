"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { mapAnchorError } from "@pm-amm/sdk";
import type { Activity } from "@/lib/activity";
import { explorer } from "@/lib/chain";
import { ago, musdc, shortAddr, signed } from "@/lib/format";
import { minOutput, quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";
import { markValue } from "@/lib/portfolio";
import { fetchChallengers, usePosition } from "@/lib/position";
import { sideFor, type Take } from "@/lib/takes";
import { useNow } from "@/lib/use-takes";
import { useWallet } from "@/lib/wallet";
import { adminHeaders, useIsAdmin } from "@/lib/use-admin";
import { useXLogin } from "@/lib/x-login";

type Tab = "discussion" | "activity" | "position" | "history" | "orders";

interface Comment {
  id: string;
  takeId: number;
  at: number;
  handle: string;
  avatar: string | null;
  text: string;
}

/** The bottom of a market page: what everyone did, what you hold, what you did, who took a side. */
export function MarketTabs({ take, activity, onDone }: { take: Take; activity: Activity[] | null; onDone: () => void }) {
  const wallet = useWallet();
  const me = wallet.publicKey?.toBase58() ?? null;
  const mine = useMemo(() => (activity && me ? activity.filter((r) => r.wallet === me) : null), [activity, me]);
  const [tab, setTab] = useState<Tab>("discussion");
  const [comments, setComments] = useState<Comment[] | null>(null);
  const loadComments = useCallback(async () => {
    const r = await fetch(`/api/comments?takeId=${take.id}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r) setComments(r.comments);
  }, [take.id]);
  useEffect(() => {
    loadComments();
    const t = setInterval(() => document.visibilityState === "visible" && loadComments(), 20_000);
    return () => clearInterval(t);
  }, [loadComments]);
  const trades = activity?.filter((r) => r.wallet).length ?? null;

  const tabs: [Tab, string, number | null][] = [
    ["discussion", "Discussion", comments?.length ?? null],
    ["activity", "Activity", trades],
    ["position", "Your position", null],
    ["history", "Your history", mine?.length ?? null],
    ["orders", "Pre-market orders", take.vault.commitCount],
  ];

  return (
    <section>
      <div className="flex gap-1 overflow-x-auto border-b border-rule" role="tablist">
        {tabs.map(([k, label, n]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`-mb-px shrink-0 border-b-2 px-3 pb-3 text-sm ${tab === k ? "border-paper text-paper" : "border-transparent text-paper-3 hover:text-paper-2"}`}
          >
            {label}
            {n !== null && n > 0 && <span className="num ml-1.5 text-xs opacity-60">{n}</span>}
          </button>
        ))}
      </div>
      <div className="mt-2">
        {tab === "discussion" && <Discussion take={take} comments={comments} activity={activity} me={me} reload={loadComments} />}
        {tab === "activity" && <Feed take={take} rows={activity} me={me} empty="No orders or trades yet." />}
        {tab === "position" && <YourPosition take={take} history={mine} onDone={onDone} />}
        {tab === "history" && (me ? <Feed take={take} rows={mine} me={me} empty="You have not traded this market from this wallet." /> : <p className="py-4 text-sm text-paper-2">Your wallet is still loading.</p>)}
        {tab === "orders" && <Orders take={take} me={me} />}
      </div>
    </section>
  );
}

function Feed({ take, rows, me, empty }: { take: Take; rows: Activity[] | null; me: string | null; empty: string }) {
  const now = useNow();
  const [all, setAll] = useState(false);
  if (!rows) return <p className="label py-4">Reading from chain…</p>;
  if (!rows.length) return <p className="py-4 text-sm text-paper-2">{empty}</p>;
  const shown = all ? rows : rows.slice(0, 15);
  const creator = take.creatorWallet?.toBase58();
  return (
    <>
      <ul className="divide-y divide-rule">
        {shown.map((r, i) => (
          <li key={`${r.sig}-${i}`} className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]">
            <span className="min-w-0 text-paper-2">
              {r.wallet ? (
                <a href={explorer("address", r.wallet)} target="_blank" rel="noreferrer" className="num text-paper hover:underline">
                  {r.wallet === me ? "You" : shortAddr(r.wallet)}
                </a>
              ) : (
                <span className="label text-sky">Market</span>
              )}
              {r.wallet && r.wallet === creator && <span className="label ml-1.5 text-back">creator</span>} {describe(r, take)}
            </span>
            <a href={explorer("tx", r.sig)} target="_blank" rel="noreferrer" className="num shrink-0 text-xs text-paper-3 hover:text-paper-2">
              {ago(r.ts, now)}
            </a>
          </li>
        ))}
      </ul>
      {rows.length > 15 && (
        <button onClick={() => setAll(!all)} className="label mt-2 hover:text-paper-2">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </>
  );
}

function Side({ action }: { action: "back" | "fade" | null }) {
  if (!action) return null;
  return <span className={action === "back" ? "text-back" : "text-fade"}>{action === "back" ? "Back" : "Fade"}</span>;
}

function describe(r: Activity, take: Take) {
  const n = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
  switch (r.kind) {
    case "order":
      return (
        <>
          placed a <Side action={r.action} /> order of <span className="num text-paper">{n(r.usdc)}</span> in the pre-market
        </>
      );
    case "buy":
      return (
        <>
          bought <span className="num text-paper">{n(r.shares)}</span> <Side action={r.action} /> shares for <span className="num">{n(r.usdc)}</span>
          {r.shares > 0 && <span className="num text-paper-3"> at {Math.round((r.usdc / r.shares) * 100)}¢</span>}
        </>
      );
    case "sell":
      return (
        <>
          sold <span className="num text-paper">{n(r.shares)}</span> <Side action={r.action} /> shares for <span className="num">{n(r.usdc)}</span>
        </>
      );
    case "claim":
      return (
        <>
          claimed <span className="num text-up">{n(r.usdc)}</span>
        </>
      );
    case "refund":
      return (
        <>
          was refunded <span className="num">{n(r.usdc)}</span>
        </>
      );
    case "launch":
      return <>opened for trading</>;
    case "resolve":
      return (
        <>
          resolved {sideFor(take, r.action ?? "back") === "yes" ? "Yes" : "No"}: <Side action={r.action} /> wins
        </>
      );
  }
}

function YourPosition({ take, history, onDone }: { take: Take; history: Activity[] | null; onDone: () => void }) {
  const wallet = useWallet();
  const { pos, refresh } = usePosition(take, wallet.publicKey);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  if (!wallet.publicKey) return <p className="py-4 text-sm text-paper-2">Your wallet is still loading.</p>;
  if (!pos) return <p className="label py-4">Reading your position…</p>;
  const has = pos.backStake + pos.fadeStake + pos.backShares + pos.fadeShares > 0;
  const spent = history?.filter((r) => r.kind === "order" || r.kind === "buy").reduce((n, r) => n + r.usdc, 0) ?? 0;
  const got = history?.filter((r) => r.kind === "sell" || r.kind === "claim" || r.kind === "refund").reduce((n, r) => n + r.usdc, 0) ?? 0;
  if (!has && !history?.length) return <p className="py-4 text-sm text-paper-2">No position on this market yet. Use the trade panel to back or fade.</p>;
  const { value, estimate } = markValue(take, pos);
  const pnl = got + value - spent;

  const sell = async (a: "back" | "fade") => {
    const shares = a === "back" ? pos.backShares : pos.fadeShares;
    const dir = sideFor(take, a) === "yes" ? "yesToUsdc" : "noToUsdc";
    const raw = Math.floor(shares * 1e6);
    if (!take.market || !wallet.client || raw <= 0) return;
    setBusy(a);
    setMsg(null);
    try {
      const q = quoteSwap(take.market, dir, raw);
      const sig = await wallet.client.send.swap(take.vault.market, dir, raw, minOutput(q));
      setMsg({ ok: true, text: `Sold ${shares.toFixed(2)} ${a === "back" ? "Back" : "Fade"} shares`, sig });
      await Promise.allSettled([refresh(), wallet.refresh()]);
      onDone();
    } catch (e) {
      const m = mapAnchorError(e);
      setMsg({ ok: false, text: m ? `${m.name}${m.msg ? `: ${m.msg}` : ""}` : String((e as Error).message ?? e).split("\n")[0] });
    }
    setBusy(null);
  };

  const rows: { a: "back" | "fade"; label: string; amount: string; sellable: number }[] = [];
  if (pos.backStake > 0) rows.push({ a: "back", label: "Back order (pre-market)", amount: musdc(pos.backStake), sellable: 0 });
  if (pos.fadeStake > 0) rows.push({ a: "fade", label: "Fade order (pre-market)", amount: musdc(pos.fadeStake), sellable: 0 });
  if (pos.backShares > 0) rows.push({ a: "back", label: "Back shares", amount: pos.backShares.toFixed(2), sellable: pos.backShares });
  if (pos.fadeShares > 0) rows.push({ a: "fade", label: "Fade shares", amount: pos.fadeShares.toFixed(2), sellable: pos.fadeShares });

  return (
    <div className="py-2">
      <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule">
        <Cell k="Put in" v={musdc(spent)} />
        <Cell k={estimate ? "Worth now (est.)" : "Worth"} v={musdc(value + got)} hint={got > 0 ? `${musdc(got)} already paid out` : undefined} />
        <Cell k="Profit / loss" v={signed(pnl)} tone={pnl >= 0 ? "text-up" : "text-down"} />
      </dl>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-rule">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className={r.a === "back" ? "text-back" : "text-fade"}>{r.label}</span>
              <span className="flex items-center gap-3">
                <span className="num">{r.amount}</span>
                {r.sellable > 0 && take.phase === "live" && <SellButton take={take} a={r.a} shares={r.sellable} busy={busy === r.a} onSell={() => sell(r.a)} />}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-paper-3">
        Pre-market orders can&apos;t be sold; they pay out after the market resolves. Shares can be sold back to the market until trading ends.
      </p>
      {msg && (
        <p className={`num mt-2 text-xs ${msg.ok ? "text-paper-2" : "text-fade"}`}>
          {msg.text}
          {msg.sig && (
            <>
              {" · "}
              <a href={explorer("tx", msg.sig)} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                view tx
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}

function SellButton({ take, a, shares, busy, onSell }: { take: Take; a: "back" | "fade"; shares: number; busy: boolean; onSell: () => void }) {
  let out: number | null = null;
  try {
    out = take.market ? quoteSwap(take.market, sideFor(take, a) === "yes" ? "yesToUsdc" : "noToUsdc", Math.floor(shares * 1e6)).out / 1e6 : null;
  } catch {
    out = null;
  }
  return (
    <button onClick={onSell} disabled={busy || out === null} className="rounded-[3px] border border-rule px-2.5 py-1 text-xs text-paper-2 hover:border-paper-3 hover:text-paper disabled:opacity-40">
      {busy ? "Signing…" : out === null ? "Sell" : `Sell for ${out.toFixed(2)}`}
    </button>
  );
}

function Cell({ k, v, hint, tone = "text-paper" }: { k: string; v: string; hint?: string; tone?: string }) {
  return (
    <div className="bg-ink-2 px-3 py-3">
      <dt className="label">{k}</dt>
      <dd className={`num mt-1 text-[15px] ${tone}`}>{v}</dd>
      {hint && <p className="mt-0.5 text-[11px] text-paper-3">{hint}</p>}
    </div>
  );
}

function Orders({ take, me }: { take: Take; me: string | null }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof fetchChallengers>> | null>(null);
  useEffect(() => {
    fetchChallengers(take).then(setRows).catch(() => setRows([]));
  }, [take.id, take.vault.commitCount]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows) return <p className="label py-4">Reading from chain…</p>;
  if (!rows.length) return <p className="py-4 text-sm text-paper-2">No pre-market orders.</p>;
  const creator = take.creatorWallet?.toBase58();
  return (
    <ul className="divide-y divide-rule">
      {rows.map((r) => (
        <li key={r.owner.toBase58()} className="num flex items-center justify-between py-2.5 text-[13px]">
          <a href={explorer("address", r.owner)} target="_blank" rel="noreferrer" className="text-paper-2 hover:text-paper">
            {r.owner.toBase58() === me ? "You" : shortAddr(r.owner.toBase58())}
            {r.owner.toBase58() === creator && <span className="label ml-2 text-back">creator</span>}
          </a>
          <span className="space-x-4">
            {r.back > 0 && <span className="text-back">back {musdc(r.back)}</span>}
            {r.fade > 0 && <span className="text-fade">fade {musdc(r.fade)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Comments from X-verified accounts, with the market's orders and trades woven in by time. */
function Discussion({ take, comments, activity, me, reload }: { take: Take; comments: Comment[] | null; activity: Activity[] | null; me: string | null; reload: () => Promise<void> }) {
  const x = useXLogin();
  const admin = useIsAdmin();
  const now = useNow();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTrades, setShowTrades] = useState(true);

  type Item = { at: number; comment?: Comment; act?: Activity };
  const items: Item[] = [
    ...(comments ?? []).map((c) => ({ at: c.at, comment: c })),
    ...(showTrades ? (activity ?? []).filter((a) => a.kind === "order" || a.kind === "buy" || a.kind === "sell" || a.kind === "launch" || a.kind === "resolve") : []).map((a) => ({ at: a.ts, act: a })),
  ].sort((a, b) => b.at - a.at);

  const post = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/comments", {
      method: "POST",
      headers: { "content-type": "application/json", ...(x.idToken ? { "privy-id-token": x.idToken } : {}) },
      body: JSON.stringify({ takeId: take.id, text, avatar: x.avatar }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : { error: "could not reach the server" };
    if (res?.ok) {
      setText("");
      await reload();
    } else setError(body.error ?? "could not post");
    setBusy(false);
  };

  const remove = async (id: string) => {
    if (!window.confirm("Remove this comment for everyone?")) return;
    await fetch(`/api/comments?id=${id}`, { method: "DELETE", headers: adminHeaders(x.idToken) });
    await reload();
  };

  return (
    <div className="py-2">
      {!x.enabled ? (
        <p className="py-2 text-sm text-paper-3">Comments need X login, which is not set up on this server.</p>
      ) : x.handle ? (
        <div className="flex gap-3">
          {x.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={x.avatar} alt="" width={32} height={32} className="size-8 shrink-0 rounded-full" />
          ) : (
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-3 text-xs">{x.handle[0].toUpperCase()}</span>
          )}
          <div className="min-w-0 flex-1">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder={`Is @${take.handle} right? Say why.`}
              className="w-full rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
            />
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-xs text-paper-3">Posting as @{x.handle} · {500 - text.length} left</span>
              <button disabled={busy || !text.trim()} onClick={post} className="rounded-[4px] bg-paper px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-40">
                {busy ? "Posting…" : "Post"}
              </button>
            </div>
            {error && <p className="mt-1 text-xs text-fade">{error}</p>}
          </div>
        </div>
      ) : (
        <p className="py-2 text-sm text-paper-2">
          <button onClick={x.login} className="text-paper underline underline-offset-2">
            Log in with X
          </button>{" "}
          to join the discussion. Every comment is tied to a real X account.
        </p>
      )}

      <label className="label mt-4 flex items-center gap-2">
        <input type="checkbox" checked={showTrades} onChange={(e) => setShowTrades(e.target.checked)} />
        Show orders and trades
      </label>

      {!comments ? (
        <p className="label py-4">Loading…</p>
      ) : items.length === 0 ? (
        <p className="py-4 text-sm text-paper-2">Quiet so far. Start it.</p>
      ) : (
        <ul className="mt-2 divide-y divide-rule">
          {items.slice(0, 60).map((it, i) =>
            it.comment ? (
              <li key={it.comment.id} className="flex gap-3 py-3">
                {it.comment.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.comment.avatar} alt="" width={32} height={32} className="size-8 shrink-0 rounded-full" />
                ) : (
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-3 text-xs">{it.comment.handle[0].toUpperCase()}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                    <a href={`https://x.com/${it.comment.handle}`} target="_blank" rel="noreferrer" className="font-medium text-paper hover:underline">
                      @{it.comment.handle}
                    </a>
                    {it.comment.handle.toLowerCase() === take.handle.toLowerCase() && <span className="label text-back">creator</span>}
                    <span className="num text-xs text-paper-3">{ago(it.comment.at, now)}</span>
                    {admin && (
                      <button onClick={() => remove(it.comment!.id)} className="ml-auto text-xs text-fade hover:underline">
                        Remove
                      </button>
                    )}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-paper-2">{it.comment.text}</p>
                </div>
              </li>
            ) : (
              <li key={`${it.act!.sig}-${i}`} className="flex items-baseline justify-between gap-4 py-2 pl-11 text-xs text-paper-3">
                <span className="min-w-0">
                  {it.act!.wallet ? (it.act!.wallet === me ? "You" : <span className="num">{shortAddr(it.act!.wallet)}</span>) : <span className="label text-sky">Market</span>} {describe(it.act!, take)}
                </span>
                <span className="num shrink-0">{ago(it.act!.ts, now)}</span>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
