"use client";
import Link from "next/link";
import { useConnectWallet } from "./connect-wallet";
import { useCallback, useEffect, useMemo, useState } from "react";
import { mapAnchorError } from "@pm-amm/sdk";
import type { Activity } from "@/lib/activity";
import { explorer } from "@/lib/chain";
import { ago, musdc, signed } from "@/lib/format";
import { minOutput, quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";
import { markValue } from "@/lib/portfolio";
import { fetchChallengers, usePosition } from "@/lib/position";
import { sideFor, type Take } from "@/lib/takes";
import { useNow } from "@/lib/use-takes";
import { useWallet } from "@/lib/wallet";
import { adminHeaders, useIsAdmin } from "@/lib/use-admin";
import { useXLogin } from "@/lib/x-login";
import { TraderAvatar, TraderLabel, TraderLink } from "./trader-label";
import { useCommentAuth, forgetCommentProof } from "@/lib/comment-auth";
import { tailHref, tailable } from "@/lib/tail";

type Tab = "discussion" | "activity" | "position" | "history" | "orders";

interface Comment {
  id: string;
  takeId: number;
  at: number;
  handle: string;
  /** Set when a wallet wrote it without an X login; `handle` is then the same address. */
  wallet?: string;
  avatar: string | null;
  text: string;
  parentId?: string;
  replyTo?: string;
  likes?: string[];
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
    ["discussion", "Comments", comments?.length ?? null],
    ["activity", "Activity", trades],
    ["position", "Your position", null],
    ["history", "Your history", mine?.length ?? null],
    ["orders", "Pre-market orders", take.vault.commitCount],
  ];

  return (
    <section>
      <div className="flex gap-6 overflow-x-auto" role="tablist">
        {tabs.map(([k, label, n]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`shrink-0 text-lg font-semibold ${tab === k ? "text-paper" : "text-paper-3 hover:text-paper-2"}`}
          >
            {label}
            {n !== null && n > 0 && ` (${n.toLocaleString("en-US")})`}
          </button>
        ))}
      </div>
      <div className="mt-2">
        {tab === "discussion" && <Discussion take={take} comments={comments} activity={activity} me={me} reload={loadComments} />}
        {tab === "activity" && <Feed take={take} rows={activity} me={me} empty="No orders or trades yet." />}
        {tab === "position" && <YourPosition take={take} history={mine} onDone={onDone} />}
        {tab === "history" && (me ? <Feed take={take} rows={mine} me={me} empty="You have not traded this market from this wallet." /> : <NoWallet />)}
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
  const open = take.phase === "challenge" || take.phase === "live";
  return (
    <>
      <ul className="divide-y divide-rule">
        {shown.map((r, i) => (
          <li key={`${r.sig}-${i}`} className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]">
            <span className="min-w-0 text-paper-2">
              {r.wallet ? (
                <TraderLink wallet={r.wallet} className="num text-paper hover:underline">
                  <TraderLabel wallet={r.wallet} me={me} />
                </TraderLink>
              ) : (
                <span className="label text-sky">Market</span>
              )}
              {r.wallet && r.wallet === creator && <span className="label ml-1.5 text-back">creator</span>} {describe(r, take)}
            </span>
            <span className="flex shrink-0 items-baseline gap-3">
              {r.wallet && r.wallet !== me && open && tailable(r.kind, r.action) && (
                <Link href={tailHref(take.id, r.action, r.usdc, r.wallet)} scroll={false} className="label text-paper-2 hover:text-paper">
                  Tail
                </Link>
              )}
              <a href={explorer("tx", r.sig)} target="_blank" rel="noreferrer" className="num text-xs text-paper-3 hover:text-paper-2">
                {ago(r.ts, now)}
              </a>
            </span>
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
          {r.shares > 0 && <span className="num text-paper-3"> at ${(r.usdc / r.shares).toFixed(2)}</span>}
        </>
      );
    case "sell":
      return (
        <>
          sold <span className="num text-paper">{n(r.shares)}</span> <Side action={r.action} /> shares for <span className="num">{n(r.usdc)}</span>
        </>
      );
    case "redeem":
      return (
        <>
          swapped <span className="num text-paper">{n(r.shares)}</span> Yes and No pairs back for <span className="num">{n(r.usdc)}</span>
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
    case "void":
      return <>was voided: no usable price, so orders are refunded pro-rata</>;
  }
}

function YourPosition({ take, history, onDone }: { take: Take; history: Activity[] | null; onDone: () => void }) {
  const wallet = useWallet();
  const { pos, refresh } = usePosition(take, wallet.publicKey);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  if (!wallet.publicKey) return <NoWallet />;
  if (!pos) return <p className="label py-4">Reading your position…</p>;
  const has = pos.backStake + pos.fadeStake + pos.backShares + pos.fadeShares > 0;
  const spent = history?.filter((r) => r.kind === "order" || r.kind === "buy").reduce((n, r) => n + r.usdc, 0) ?? 0;
  const got = history?.filter((r) => r.kind === "sell" || r.kind === "redeem" || r.kind === "claim" || r.kind === "refund").reduce((n, r) => n + r.usdc, 0) ?? 0;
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
          <TraderLink wallet={r.owner.toBase58()} className="text-paper-2 hover:text-paper">
            <TraderLabel wallet={r.owner.toBase58()} me={me} />
            {r.owner.toBase58() === creator && <span className="label ml-2 text-back">creator</span>}
          </TraderLink>
          <span className="space-x-4">
            {r.back > 0 && <span className="text-back">back {musdc(r.back)}</span>}
            {r.fade > 0 && <span className="text-fade">fade {musdc(r.fade)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Comments from X-verified accounts or signed browser wallets: newest or most liked first, with
 * one level of replies. X wins when both are there; a wallet shows its X handle if it opted in.
 */
function Discussion({ take, comments, reload }: { take: Take; comments: Comment[] | null; activity?: Activity[] | null; me?: string | null; reload: () => Promise<void> }) {
  const x = useXLogin();
  const auth = useCommentAuth();
  const connectWallet = useConnectWallet();
  const [authError, setAuthError] = useState<string | null>(null);
  const admin = useIsAdmin();
  const now = useNow();
  const [order, setOrder] = useState<"newest" | "top">("newest");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const roots = (comments ?? []).filter((c) => !c.parentId);
  const repliesOf = (id: string) => (comments ?? []).filter((c) => c.parentId === id).sort((a, b) => a.at - b.at);
  const likes = (c: Comment) => c.likes?.length ?? 0;
  roots.sort(order === "top" ? (a, b) => likes(b) - likes(a) || b.at - a.at : (a, b) => b.at - a.at);

  // A wallet signature the user cancels is an answer, not an error to dwell on.
  const signed = async () => {
    try {
      return await auth.headers();
    } catch (e) {
      const msg = (e as Error).message;
      throw new Error(/reject|cancel|denied/i.test(msg) ? "Signature cancelled" : msg);
    }
  };

  const send = async (text: string, parent?: Comment) => {
    let headers: Record<string, string>;
    try {
      headers = await signed();
    } catch (e) {
      return (e as Error).message;
    }
    const res = await fetch("/api/comments", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ takeId: take.id, text, avatar: auth.mode === "x" ? x.avatar : undefined, parentId: parent?.id }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : { error: "could not reach the server" };
    if (res?.status === 401) forgetCommentProof();
    if (!res?.ok) return (body.error as string) ?? "could not post";
    if (parent) setOpen((o) => new Set(o).add(parent.parentId ?? parent.id));
    setReplyTo(null);
    await reload();
    return null;
  };

  const like = async (c: Comment) => {
    if (!auth.mode) return x.enabled ? x.login() : connectWallet();
    setAuthError(null);
    try {
      const res = await fetch(`/api/comments?id=${c.id}`, { method: "PATCH", headers: await signed() });
      if (!res.ok) {
        // A proof the server no longer accepts is dropped, so the next try signs afresh.
        if (res.status === 401) forgetCommentProof();
        return setAuthError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `could not like (HTTP ${res.status})`);
      }
    } catch (e) {
      return setAuthError((e as Error).message);
    }
    await reload();
  };
  const liked = (c: Comment) => !!auth.id && !!c.likes?.includes(auth.id);

  const remove = async (id: string) => {
    if (!window.confirm("Remove this comment for everyone?")) return;
    await fetch(`/api/comments?id=${id}`, { method: "DELETE", headers: await adminHeaders(x) });
    await reload();
  };

  const row = (c: Comment, nested = false) => (
    <div key={c.id} className={`flex gap-3 ${nested ? "mt-4" : ""}`}>
      {c.wallet ? <TraderAvatar wallet={c.wallet} size={nested ? 32 : 40} /> : <Avatar src={c.avatar} handle={c.handle} size={nested ? 32 : 40} />}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          {c.wallet ? (
            <TraderLink wallet={c.wallet} className="text-[15px] font-semibold text-paper hover:underline">
              <TraderLabel wallet={c.wallet} avatar={false} />
            </TraderLink>
          ) : (
            <a href={`https://x.com/${c.handle}`} target="_blank" rel="noreferrer" className="text-[15px] font-semibold text-paper hover:underline">
              {c.handle}
            </a>
          )}
          {c.handle.toLowerCase() === take.handle.toLowerCase() && <span className="rounded-[4px] bg-ink-3 px-1.5 py-0.5 text-[11px] text-paper-2">Creator</span>}
          <span className="text-sm text-paper-3">{ago(c.at, now)}</span>
          {admin && (
            <button onClick={() => remove(c.id)} className="ml-auto text-xs text-paper-3 hover:text-fade">
              Remove
            </button>
          )}
        </p>
        {c.replyTo && <p className="mt-0.5 text-[15px] text-[#1d9bf0]">{replyLabel(c.replyTo)}</p>}
        <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-paper">{c.text}</p>
        <div className="mt-2 flex items-center gap-5 text-sm text-paper-2">
          <button onClick={() => like(c)} className={`flex items-center gap-1.5 hover:text-paper ${liked(c) ? "text-down" : ""}`} aria-label="Like">
            <Glyph d={HEART} filled={liked(c)} />
            <span className="num">{likes(c)}</span>
          </button>
          <button
            onClick={() => (auth.mode ? setReplyTo(replyTo?.id === c.id ? null : c) : x.enabled ? x.login() : connectWallet())}
            className="flex items-center gap-1.5 hover:text-paper"
          >
            <Glyph d={BUBBLE} />
            Reply
          </button>
        </div>
        {replyTo?.id === c.id && (
          <div className="mt-3">
            <Composer placeholder={`Reply to ${c.wallet ? "this trader" : `@${c.handle}`}`} onSend={(t) => send(t, c)} autoFocus />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="py-4">
      {auth.mode ? (
        <>
          <Composer placeholder="Add a comment…" onSend={(t) => send(t)} />
          {auth.mode === "wallet" && (
            <p className="mt-1 pl-5 text-xs text-paper-3">
              Posting as <TraderLabel wallet={auth.id!} avatar={false} />. Your wallet signs a message once an hour; it sends no transaction.
            </p>
          )}
        </>
      ) : (
        <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-full border border-rule py-2 pl-5 pr-2 text-[15px] text-paper-3">
          Add a comment…
          <span className="flex gap-2">
            {x.enabled && (
              <button onClick={x.login} className="rounded-full bg-paper px-4 py-1.5 text-sm font-semibold text-ink">
                Log in with X
              </button>
            )}
            <button onClick={connectWallet} className="rounded-full border border-rule px-4 py-1.5 text-sm text-paper hover:border-paper-3">
              Connect wallet
            </button>
          </span>
        </div>
      )}
      {authError && <p className="mt-1 pl-5 text-xs text-fade">{authError}</p>}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <select
          value={order}
          onChange={(e) => setOrder(e.target.value as "newest" | "top")}
          className="bg-transparent text-[15px] text-paper outline-none"
          aria-label="Sort comments"
        >
          <option value="newest">Newest</option>
          <option value="top">Most liked</option>
        </select>
        <span className="flex items-center gap-2 rounded-full bg-ink-3 px-3 py-1.5 text-sm text-paper-2">
          <Glyph d={SHIELD} />
          Beware of external links.
        </span>
      </div>

      {!comments ? (
        <p className="label py-6">Loading…</p>
      ) : roots.length === 0 ? (
        <p className="py-8 text-center text-sm text-paper-2">No comments yet. Is @{take.handle} right? Say why.</p>
      ) : (
        <ul className="mt-6 space-y-7">
          {roots.map((c) => {
            const replies = repliesOf(c.id);
            const shown = open.has(c.id);
            return (
              <li key={c.id}>
                {row(c)}
                {replies.length > 0 && (
                  <div className="ml-[52px]">
                    <button
                      onClick={() => setOpen((o) => {
                        const n = new Set(o);
                        if (n.has(c.id)) n.delete(c.id);
                        else n.add(c.id);
                        return n;
                      })}
                      className="mt-3 flex items-center gap-1.5 text-sm text-paper-2 hover:text-paper"
                    >
                      {replies.length} {replies.length === 1 ? "Reply" : "Replies"}
                      <span className={`inline-block transition-transform ${shown ? "rotate-180" : ""}`}>⌄</span>
                    </button>
                    {shown && replies.map((r) => row(r, true))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A reply's "@who": a wallet address shows as its trader label, an X handle as itself. */
function replyLabel(to: string) {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(to) ? <TraderLabel wallet={to} avatar={false} /> : `@${to}`;
}

/** The comment box: one line that grows, with Post inside it. */
function Composer({ placeholder, onSend, autoFocus = false }: { placeholder: string; onSend: (text: string) => Promise<string | null>; autoFocus?: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const post = async () => {
    setBusy(true);
    setError(null);
    const err = await onSend(text.trim());
    if (err) setError(err);
    else setText("");
    setBusy(false);
  };
  return (
    <div>
      <div className="flex items-end gap-2 rounded-[24px] border border-rule py-2 pl-5 pr-2 focus-within:border-paper-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && text.trim() && !busy) {
              e.preventDefault();
              post();
            }
          }}
          rows={Math.min(5, Math.max(1, text.split("\n").length))}
          maxLength={500}
          autoFocus={autoFocus}
          placeholder={placeholder}
          className="min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-relaxed outline-none placeholder:text-paper-3"
        />
        <button disabled={busy || !text.trim()} onClick={post} className="rounded-full bg-paper px-5 py-2 text-sm font-semibold text-ink disabled:opacity-40">
          {busy ? "Posting…" : "Post"}
        </button>
      </div>
      {error && <p className="mt-1 pl-5 text-xs text-fade">{error}</p>}
    </div>
  );
}

function Avatar({ src, handle, size }: { src: string | null; handle: string; size: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-ink-3 text-sm text-paper-2" style={{ width: size, height: size }}>
      {handle[0].toUpperCase()}
    </span>
  );
}

const HEART = "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z";
const BUBBLE = "M4 12a8 8 0 1 1 3.5 6.6L4 20l1.2-3.6A8 8 0 0 1 4 12Z";
const SHIELD = "M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z";

function Glyph({ d, filled = false }: { d: string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function NoWallet() {
  const wallet = useWallet();
  const connectWallet = useConnectWallet();
  if (wallet.status !== "none") return <p className="py-4 text-sm text-paper-2">Your wallet is still loading.</p>;
  return (
    <p className="py-4 text-sm text-paper-2">
      <button onClick={connectWallet} className="underline underline-offset-2">Connect a wallet</button> to trade and see your position.
    </p>
  );
}
