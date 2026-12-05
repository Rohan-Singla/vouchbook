"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ShareLink } from "./share-link";
import { fullTime, shortTime, usdNum } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { useXLogin } from "@/lib/x-login";

interface Post {
  id: string;
  text: string;
  createdAt: string;
  likes: number;
  replies: number;
  author: { handle: string; name: string; avatar: string | null; verified: boolean };
}

interface PoolHit {
  pool: string;
  name: string;
  dex: string | null;
  symbol: string;
  priceUsd: number;
  liquidityUsd: number;
  volume24hUsd: number;
  imageUrl: string | null;
  coinId: string | null;
  mint: string;
}

/** 4 significant digits in plain decimals (never "2.7e-8"). */
const plain = (n: number) =>
  n >= 1 ? n.toFixed(2) : n.toFixed(Math.min(20, Math.max(0, 3 - Math.floor(Math.log10(n))))).replace(/0+$/, "").replace(/\.$/, "");

interface Submission {
  id: string;
  createdAt: number;
  status: "pending" | "approved" | "listed" | "rejected" | "failed";
  handle: string;
  asset: string;
  above: string;
  side: "yes" | "no";
  deadlineTs: number;
  reason?: string;
  takeId?: number;
  error?: string;
}

const CHALLENGE = [
  [60, "1 hour"],
  [360, "6 hours"],
  [1440, "1 day"],
  [4320, "3 days"],
] as const;
const MIN_LIQUIDITY = 50_000;

/** A local datetime-input value ("2026-12-06T18:00") for a unix time, in the viewer's timezone. */
const toInput = (ts: number) => {
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function SubmitForm() {
  const { publicKey } = useWallet();
  const x = useXLogin();
  const [link, setLink] = useState("");
  const [post, setPost] = useState<Post | null>(null);
  const [postError, setPostError] = useState<string | null>(null);
  const [quote, setQuote] = useState("");

  const [q, setQ] = useState("");
  const [pools, setPools] = useState<PoolHit[] | null>(null);
  const [pool, setPool] = useState<PoolHit | null>(null);

  const [side, setSide] = useState<"yes" | "no">("yes");
  const [above, setAbove] = useState("");
  const [deadline, setDeadline] = useState(() => toInput(Math.ceil((Date.now() / 1000 + 2 * 86400) / 3600) * 3600));
  const [challengeMins, setChallengeMins] = useState(360);
  const [windowMins, setWindowMins] = useState(5);

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [mine, setMine] = useState<Submission[] | null>(null);

  // Post preview, as soon as the link looks like a post.
  useEffect(() => {
    setPost(null);
    setPostError(null);
    if (!/\/status\/\d+/.test(link)) return;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/xpost?url=${encodeURIComponent(link.trim())}`);
      const body = await res.json();
      if (res.ok) {
        setPost(body);
        setQuote(body.text.slice(0, 280));
      } else setPostError(body.error);
    }, 300);
    return () => clearTimeout(t);
  }, [link]);

  // Token search, debounced.
  useEffect(() => {
    setPools(null);
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/tokens?q=${encodeURIComponent(q.trim())}`);
      setPools(res.ok ? (await res.json()).pools : []);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const loadMine = async () => {
    if (!publicKey) return;
    const res = await fetch(`/api/submissions?wallet=${publicKey.toBase58()}`);
    if (res.ok) setMine((await res.json()).submissions);
  };
  useEffect(() => {
    loadMine();
    const t = setInterval(loadMine, 20_000);
    return () => clearInterval(t);
  }, [publicKey?.toBase58()]); // eslint-disable-line react-hooks/exhaustive-deps

  const deadlineTs = useMemo(() => Math.floor(new Date(deadline).getTime() / 60_000) * 60, [deadline]);
  const ready = post && pool && Number(above) > 0 && Number.isFinite(deadlineTs);

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setResult(null);
    const res = await fetch("/api/submissions", {
      method: "POST",
      headers: { "content-type": "application/json", ...(x.idToken ? { "privy-id-token": x.idToken } : {}) },
      body: JSON.stringify({
        post: link.trim(),
        quote,
        asset: pool!.symbol,
        pool: pool!.pool,
        above: above.trim(),
        side,
        deadlineTs,
        challengeMins,
        windowMins,
        submitter: publicKey?.toBase58(),
      }),
    });
    const body = await res.json();
    setBusy(false);
    if (res.ok) {
      setResult({
        ok: true,
        msg: body.submission?.byCreator
          ? "Sent for review, marked as confirmed by you. A reviewer checks it before it goes live; you'll see the status below."
          : "Sent for review. A reviewer checks it before it goes live; you'll see the status below.",
      });
      setLink("");
      setPool(null);
      setQ("");
      setAbove("");
      loadMine();
    } else setResult({ ok: false, msg: body.error });
  };

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
      <div className="space-y-8 lg:col-span-7">
        <XAccount />
        <Step n={1} title="The post">
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://x.com/someone/status/1234567890"
            className="w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none placeholder:text-paper-3 focus:border-paper-3"
          />
          {postError && <p className="mt-2 text-sm text-fade">{postError}</p>}
          {post && (
            <div className="card mt-3 p-4">
              <div className="flex items-center gap-3">
                {post.author.avatar && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={post.author.avatar} alt="" width={36} height={36} className="rounded-full" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {post.author.name} {post.author.verified && <span className="text-back" title="Verified on X">✓</span>}
                  </p>
                  <p className="text-xs text-paper-3">@{post.author.handle}</p>
                </div>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed">{post.text}</p>
              <p className="num mt-3 text-xs text-paper-3">
                {post.likes.toLocaleString()} likes · {post.replies.toLocaleString()} replies · {post.createdAt.slice(0, 10)}
              </p>
            </div>
          )}
          {post && <CreatorCheck author={post.author.handle} />}
          {post && (
            <label className="mt-4 block">
              <span className="label">The creator&apos;s words, as shown on the market</span>
              <textarea
                value={quote}
                onChange={(e) => setQuote(e.target.value.slice(0, 280))}
                rows={3}
                className="mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none focus:border-paper-3"
              />
            </label>
          )}
        </Step>

        <Step n={2} title="The token">
          {pool ? (
            <div className="card flex items-center justify-between gap-3 p-3">
              <PoolLine p={pool} />
              <button onClick={() => setPool(null)} className="text-xs text-paper-2 underline underline-offset-2">
                change
              </button>
            </div>
          ) : (
            <>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search a token: SOL, WIF, BONK…"
                className="w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none placeholder:text-paper-3 focus:border-paper-3"
              />
              {pools && (
                <ul className="card mt-2 divide-y divide-rule">
                  {pools.length === 0 && <li className="p-3 text-sm text-paper-2">No Solana pools found.</li>}
                  {pools.map((p) => {
                    const thin = p.liquidityUsd < MIN_LIQUIDITY;
                    const unlisted = !p.coinId;
                    return (
                      <li key={p.pool}>
                        <button
                          disabled={thin || unlisted}
                          onClick={() => {
                            setPool(p);
                            if (!above) setAbove(plain(p.priceUsd));
                          }}
                          className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-ink-3 disabled:opacity-50"
                        >
                          <PoolLine p={p} />
                          {unlisted ? (
                            <span className="shrink-0 text-xs text-fade">not a listed coin</span>
                          ) : (
                            thin && <span className="shrink-0 text-xs text-paper-3">too thin</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-2 text-xs text-paper-3">
                Pools from CoinGecko&apos;s on-chain data, deepest first. Only coins CoinGecko lists can be used, which keeps out copycat
                tokens with the same ticker, and pools under $50k of liquidity are refused so one trade cannot move the resolution price.
              </p>
            </>
          )}
        </Step>

        <Step n={3} title="The call">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="label">The creator says {pool?.symbol ?? "it"} ends</span>
              <div className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-rule bg-rule">
                {(["yes", "no"] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setSide(s)}
                    className={`py-2 text-sm ${side === s ? "bg-paper text-ink" : "bg-ink-2 text-paper-2 hover:text-paper"}`}
                  >
                    {s === "yes" ? "Above" : "Below"}
                  </button>
                ))}
              </div>
            </label>
            <label className="block">
              <span className="label">Price level (USD)</span>
              <input
                inputMode="decimal"
                value={above}
                onChange={(e) => setAbove(e.target.value.replace(/[^\d.]/g, ""))}
                placeholder="67.5"
                className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3"
              />
            </label>
            <label className="block">
              <span className="label">Deadline (your time)</span>
              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3 [color-scheme:inherit]"
              />
            </label>
            <label className="block">
              <span className="label">Pre-market lasts</span>
              <select
                value={challengeMins}
                onChange={(e) => setChallengeMins(Number(e.target.value))}
                className="mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3"
              >
                {CHALLENGE.map(([m, l]) => (
                  <option key={m} value={m}>{l} after listing</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Resolution price</span>
              <select
                value={windowMins}
                onChange={(e) => setWindowMins(Number(e.target.value))}
                className="mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3"
              >
                {[1, 5, 10, 15].map((m) => (
                  <option key={m} value={m}>{m}-minute mean before the deadline</option>
                ))}
              </select>
            </label>
          </div>
        </Step>
      </div>

      <aside className="lg:col-span-5">
        <div className="card p-5 lg:sticky lg:top-20">
          <p className="label">Your market</p>
          <p className="mt-3 text-lg leading-snug">
            {pool && above ? (
              <>
                {post ? `@${post.author.handle}` : "The creator"} says {pool.symbol} {side === "yes" ? "ends above" : "ends at or below"} ${above} at{" "}
                {Number.isFinite(deadlineTs) ? shortTime(deadlineTs) : "…"}.
              </>
            ) : (
              <span className="text-paper-3">Fill in the post, token and call.</span>
            )}
          </p>
          {pool && Number.isFinite(deadlineTs) && (
            <p className="mt-3 text-xs leading-relaxed text-paper-2">
              Resolves on the {windowMins}-minute average of {pool.name} on CoinGecko ending {fullTime(deadlineTs)}. The pre-market runs for{" "}
              {CHALLENGE.find(([m]) => m === challengeMins)?.[1]} once it is listed, then it trades live.
            </p>
          )}
          <button
            disabled={!ready || busy || (x.enabled && !x.handle)}
            onClick={submit}
            className="mt-5 w-full rounded-[4px] bg-back py-3 text-sm font-semibold text-on-accent disabled:opacity-40"
          >
            {busy ? "Checking…" : "Create market"}
          </button>
          {x.enabled && !x.handle && <p className="mt-3 text-sm text-gold">Connect X above to create a market.</p>}
          {result && <p className={`mt-3 text-sm ${result.ok ? "text-paper-2" : "text-fade"}`}>{result.msg}</p>}
          <p className="mt-4 text-xs leading-relaxed text-paper-3">
            A reviewer checks every market before it goes live: that the post really makes this call, and that the terms are fair to
            both sides.
          </p>
        </div>

        <section className="mt-8">
          <h2 className="label border-b border-rule pb-3">Your submissions</h2>
          {!publicKey ? (
            <p className="mt-3 text-sm text-paper-2">Setting up your wallet…</p>
          ) : !mine || mine.length === 0 ? (
            <p className="mt-3 text-sm text-paper-2">Nothing submitted from this wallet yet.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {mine.map((s) => (
                <li key={s.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span>
                      @{s.handle}: {s.asset} {s.side === "yes" ? "above" : "at or below"} ${s.above}
                    </span>
                    <StatusChip s={s} />
                  </div>
                  <p className="num mt-1 text-xs text-paper-3">deadline {shortTime(s.deadlineTs)}</p>
                  {s.status === "rejected" && <p className="mt-1 text-xs text-fade">{s.reason}</p>}
                  {s.status === "failed" && <p className="mt-1 text-xs text-fade">Could not open: {s.error}</p>}
                  {s.status === "listed" && (
                    <span className="mt-1 flex gap-4">
                      <Link href={`/take/${s.takeId}`} className="text-xs text-back underline underline-offset-2">
                        Open market #{s.takeId}
                      </Link>
                      <ShareLink
                        path={`/take/${s.takeId}`}
                        text={`New market on Vouchbook: @${s.handle} says ${s.asset} ${s.side === "yes" ? "above" : "at or below"} $${s.above} by ${shortTime(s.deadlineTs)}. Back or fade:`}
                      />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="flex items-baseline gap-3 text-lg font-medium">
        <span className="num text-sm text-back">0{n}</span>
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function PoolLine({ p }: { p: PoolHit }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-[6px] bg-ink-3 font-mono text-xs">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt="" className="size-full object-cover" />
        ) : (
          p.symbol.slice(0, 1)
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm">
          {p.symbol} <span className="text-paper-3">· {p.name}{p.dex ? ` on ${p.dex}` : ""}</span>
        </span>
        <span className="num block text-xs text-paper-3">
          ${plain(p.priceUsd)} · liquidity {usdNum(p.liquidityUsd)} · 24h vol {usdNum(p.volume24hUsd)} · {p.mint.slice(0, 4)}…{p.mint.slice(-4)}
        </span>
      </span>
    </span>
  );
}

const STATUS: Record<Submission["status"], [string, string]> = {
  pending: ["In review", "border-rule text-paper-2"],
  approved: ["Approved, opening", "border-back/50 text-back"],
  listed: ["Live", "border-back/50 text-back"],
  rejected: ["Rejected", "border-fade/50 text-fade"],
  failed: ["Failed", "border-fade/50 text-fade"],
};

function StatusChip({ s }: { s: Submission }) {
  const [label, cls] = STATUS[s.status];
  return <span className={`num shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[11px] uppercase tracking-wider ${cls}`}>{label}</span>;
}

/** The X account markets are created under: required, and shown with a way to disconnect. */
function XAccount() {
  const x = useXLogin();
  if (!x.enabled) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-[6px] border border-rule bg-ink-2 px-4 py-3">
      {x.handle ? (
        <>
          <div className="flex min-w-0 items-center gap-2.5">
            {x.avatar && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={x.avatar} alt="" width={28} height={28} className="size-7 rounded-full" />
            )}
            <p className="truncate text-sm text-paper">
              Creating as <span className="font-medium">@{x.handle}</span>
            </p>
          </div>
          <button onClick={x.logout} className="shrink-0 rounded-[4px] border border-rule px-3 py-1.5 text-sm text-paper-2 hover:border-fade/60 hover:text-fade">
            Disconnect X
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-paper-2">Connect your X account to create a market. Your handle is shown to the reviewer.</p>
          <button
            onClick={x.login}
            disabled={!x.ready}
            className="shrink-0 rounded-[4px] bg-paper px-3 py-1.5 text-sm font-semibold text-ink hover:bg-paper/85 disabled:opacity-40"
          >
            Connect X
          </button>
        </>
      )}
    </div>
  );
}

/** Whether the connected X account wrote the post: if so, the market is confirmed by the creator. */
function CreatorCheck({ author }: { author: string }) {
  const x = useXLogin();
  if (!x.enabled || !x.handle) return null;
  const mine = x.handle.toLowerCase() === author.toLowerCase();
  return mine ? (
    <p className="mt-3 rounded-[6px] border border-back/40 bg-back/10 px-4 py-3 text-sm text-paper">
      <span className="font-medium text-back">✓ You wrote this post.</span> The market will show as confirmed by the creator.
    </p>
  ) : (
    <p className="mt-3 rounded-[6px] border border-rule px-4 py-3 text-sm text-paper-2">
      This is @{author}&apos;s post, not yours, so it goes in as a community submission. @{author} can confirm it later by
      connecting X and submitting the same post.
    </p>
  );
}
