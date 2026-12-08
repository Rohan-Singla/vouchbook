"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callProblem } from "@backtake/shared";
import { KINDS, moveText, type CallKind } from "@/lib/calls";
import { useCommentAuth } from "@/lib/comment-auth";
import { fullTime, usdNum } from "@/lib/format";
import { useXLogin } from "@/lib/x-login";
import { useConnectWallet } from "./connect-wallet";
import { Info } from "./info";

interface Draft {
  post: { id: string; text: string; createdAt: string; author: { handle: string; name: string; avatar: string | null } };
  draft: { asset: string | null; kind: CallKind | null; target: number | null; deadlineTs: number | null; horizon: string | null; priceThen: number | null };
  already: "pending" | "approved" | "rejected" | null;
}

const DAY = 86400;
const pad = (n: number) => String(n).padStart(2, "0");
/** A datetime-local value for a unix time, in the viewer's timezone. */
const toInput = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const endOfYear = (ts: number) => Date.UTC(new Date(ts * 1000).getUTCFullYear(), 11, 31, 23, 59) / 1000;

/**
 * Log a price call someone made on X, so it counts toward their scorecard. No market is created:
 * an admin checks the reading (and whether it was a joke), then it is scored against CoinGecko at
 * the deadline.
 */
export function LogCall() {
  const x = useXLogin();
  const auth = useCommentAuth();
  const connectWallet = useConnectWallet();
  const [link, setLink] = useState("");
  const [d, setD] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asset, setAsset] = useState("");
  const [kind, setKind] = useState<CallKind>("hit-high");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("post");
    if (p) setLink(p);
  }, []);

  // A pasted link is read once it looks like a post; what the post seems to say fills the form.
  useEffect(() => {
    const url = link.trim();
    setD(null);
    setError(null);
    setSent(null);
    if (!/(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+/.test(url)) return;
    let live = true;
    setLoading(true);
    fetch(`/api/calls?draft=${encodeURIComponent(url)}`)
      .then(async (r) => {
        const b = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) return setError(b.error ?? `HTTP ${r.status}`);
        const got = b as Draft;
        setD(got);
        setAsset(got.draft.asset ?? "");
        setKind(got.draft.kind ?? "hit-high");
        setTarget(got.draft.target ? String(got.draft.target) : "");
        setDeadline(got.draft.deadlineTs ? toInput(got.draft.deadlineTs) : "");
      })
      .catch(() => live && setError("could not reach Vouchbook; try again"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [link]);

  const postedAt = d ? Math.floor(Date.parse(d.post.createdAt) / 1000) : 0;
  const deadlineTs = deadline ? Math.floor(new Date(deadline).getTime() / 1000) : NaN;
  // Only meaningful while the coin is the one the price at posting was read for.
  const problem = d?.draft.priceThen && asset === d.draft.asset && Number(target) > 0 ? callProblem(kind, Number(target), d.draft.priceThen) : null;
  const ready = !!d && !d.already && asset.trim() && Number(target) > 0 && deadlineTs > postedAt && !problem;
  const move = d?.draft.priceThen && Number(target) > 0 ? moveText({ target: Number(target), priceThen: d.draft.priceThen }) : null;

  const submit = async () => {
    if (!ready || !d) return;
    if (!auth.mode) return x.enabled ? x.login() : connectWallet();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/calls", {
        method: "POST",
        headers: { "content-type": "application/json", ...(await auth.headers()) },
        body: JSON.stringify({ url: link.trim(), asset, kind, target: Number(target), deadlineTs }),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b.error ?? `HTTP ${res.status}`);
      setSent(d.post.author.handle);
    } catch (e) {
      const m = (e as Error).message;
      setError(/reject|cancel|denied/i.test(m) ? "Signing was cancelled." : m);
    } finally {
      setBusy(false);
    }
  };

  if (sent)
    return (
      <div className="card max-w-xl p-6">
        <p className="text-lg text-paper">Logged. Thanks.</p>
        <p className="mt-2 text-sm text-paper-2">
          An admin checks it, usually within a day. Once approved it shows on{" "}
          <Link href={`/creator/${sent}`} className="text-paper underline decoration-rule underline-offset-4">
            @{sent}&apos;s scorecard
          </Link>{" "}
          and is scored when the deadline passes, or sooner if the price gets there first.
        </p>
        <button onClick={() => setLink("")} className="mt-5 text-sm text-paper-2 underline underline-offset-2 hover:text-paper">
          Log another
        </button>
      </div>
    );

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <label htmlFor="call-link" className="label">
          Post on X
        </label>
        <input
          id="call-link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://x.com/creator/status/…"
          className="mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none placeholder:text-paper-3 focus:border-paper-3"
        />
        {loading && <p className="mt-2 text-xs text-paper-3">Reading the post…</p>}
      </div>

      {d && (
        <>
          <blockquote className="card p-4">
            <p className="text-xs text-paper-3">
              @{d.post.author.handle} · {fullTime(postedAt)}
            </p>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-paper">{d.post.text}</p>
          </blockquote>
          {d.already ? (
            <p className="text-sm text-paper-2">
              This post is already logged ({d.already === "pending" ? "waiting for an admin" : d.already}).{" "}
              <Link href={`/creator/${d.post.author.handle}`} className="text-paper underline decoration-rule underline-offset-4">
                See @{d.post.author.handle}&apos;s scorecard
              </Link>
              .
            </p>
          ) : (
            <>
              <p className="text-xs text-paper-3">
                {d.draft.asset ? "We filled in what the post seems to say. Check it against the post and fix anything that is off." : "We could not read a price call out of this post. Fill it in from what it says."}
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="call-asset" className="label">
                    Coin
                  </label>
                  <input
                    id="call-asset"
                    value={asset}
                    onChange={(e) => setAsset(e.target.value.toUpperCase().replace(/[^A-Z0-9$]/g, "").slice(0, 11))}
                    placeholder="SOL"
                    className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none focus:border-paper-3"
                  />
                </div>
                <div>
                  <span className="flex items-center gap-1.5">
                    <label htmlFor="call-target" className="label">
                      Price, USD
                    </label>
                    <Info>The price the post names. Market caps and percentages do not count: turn them into a price or skip the post.</Info>
                  </span>
                  <input
                    id="call-target"
                    inputMode="decimal"
                    value={target}
                    onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ""))}
                    placeholder="300"
                    className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none focus:border-paper-3"
                  />
                  {d.draft.priceThen && (
                    <p className="num mt-1 text-[11px] text-paper-3">
                      {asset || "It"} was {usdNum(d.draft.priceThen)} when posted{move ? ` · ${move}` : ""}
                    </p>
                  )}
                </div>
              </div>

              <fieldset>
                <legend className="label">The call is that it…</legend>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {KINDS.map((k) => (
                    <button
                      key={k.kind}
                      type="button"
                      onClick={() => setKind(k.kind)}
                      aria-pressed={kind === k.kind}
                      className={`rounded-[4px] border px-3 py-2.5 text-left ${kind === k.kind ? "border-paper bg-ink-3" : "border-rule hover:border-paper-3"}`}
                    >
                      <span className="block text-sm text-paper">{k.verb}</span>
                      <span className="block text-[11px] leading-snug text-paper-3">{k.help}</span>
                    </button>
                  ))}
                </div>
              </fieldset>

              <div>
                <label htmlFor="call-deadline" className="label">
                  By when
                </label>
                <input
                  id="call-deadline"
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none focus:border-paper-3"
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  {(
                    [
                      ["1 day", postedAt + DAY],
                      ["1 week", postedAt + 7 * DAY],
                      ["1 month", postedAt + 30 * DAY],
                      ["End of year", endOfYear(postedAt)],
                    ] as const
                  ).map(([label, ts]) => (
                    <button key={label} type="button" onClick={() => setDeadline(toInput(ts))} className="rounded-full border border-rule px-3 py-1 text-xs text-paper-2 hover:border-paper-3">
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-paper-3">
                  {d.draft.horizon ? `The post says "${d.draft.horizon}". ` : "The post gives no time frame; pick one that is fair to it. "}
                  Presets count from when it was posted. A deadline already past is fine: the call is scored straight away.
                </p>
              </div>

              {problem && <p className="text-sm text-fade">Check this: {problem}.</p>}
              <button
                onClick={submit}
                disabled={!ready || busy}
                className="w-full rounded-[4px] bg-back px-5 py-3 text-sm font-semibold text-on-accent hover:bg-back/90 disabled:opacity-40"
              >
                {busy ? "Logging…" : auth.mode ? "Log this call" : x.enabled ? "Log in with X to log it" : "Connect a wallet to log it"}
              </button>
            </>
          )}
        </>
      )}
      {error && <p className="text-sm text-fade">{error}</p>}
    </div>
  );
}
