"use client";
import { marketPath } from "@/lib/market-path";
import { Info } from "@/components/info";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ShareLink } from "./share-link";
import { fullTime, localInput, shortTime, usdNum } from "@/lib/format";
import { useWallet } from "@/lib/wallet";
import { submissionQuestion } from "@/lib/submission-text";
import { byteLength, DEFAULT_MIN_TOTAL, fitBytes, isTrade, KIND_LABEL, MAX_QUOTE_BYTES, MIN_TOTALS, secondLineProblem, touchKind, type MarketKind } from "@backtake/shared";
import { useXLogin } from "@/lib/x-login";

interface Post {
  id: string;
  text: string;
  createdAt: string;
  likes: number;
  replies: number;
  author: { id: string | null; handle: string; name: string; avatar: string | null; verified: boolean };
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
  kind?: MarketKind;
  pool: string;
  upper?: string;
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

/** Pre-market lengths the lister can pick, in minutes. The API accepts 10 minutes to 7 days. */
/** Fast-market deadlines, in hours from now. Review still needs time, so nothing under two hours. */
const FAST_PRESETS = [2, 4, 12, 24];

const CHALLENGE = [
  [10, "10 minutes"],
  [30, "30 minutes"],
  [60, "1 hour"],
  [180, "3 hours"],
  [360, "6 hours"],
  [720, "12 hours"],
  [1440, "1 day"],
  [4320, "3 days"],
  [10080, "7 days"],
] as const;
const MIN_LIQUIDITY = 50_000;
const MIN_LIQUIDITY_HIT = 500_000;

/** Form types. "updown" is an Above market whose line is the price when you submit. */
type FormKind = MarketKind | "updown";
const TYPES: { kind: FormKind; label: string; hint: string; sides: [string, string] }[] = [
  { kind: "above", label: "Above / below", hint: "Price at the deadline against a line", sides: ["Above", "Below"] },
  { kind: "updown", label: "Up or down", hint: "Higher or lower than right now", sides: ["Up", "Down"] },
  { kind: "range", label: "Price range", hint: "Ends between two prices", sides: ["In range", "Outside"] },
  { kind: "hit-high", label: "Hit price", hint: "Trades at a price at any point", sides: ["Hits it", "Doesn't"] },
  { kind: "hit-low", label: "Drop to", hint: "Falls to a price at any point", sides: ["Drops to it", "Doesn't"] },
  { kind: "outperform", label: "Outperforms", hint: "One coin beats another", sides: ["First wins", "Second wins"] },
  { kind: "fear-greed", label: "Fear & Greed", hint: "CoinGecko's sentiment index", sides: ["Above", "At or below"] },
  { kind: "long", label: "Long", hint: "A posted long: take profit before stop?", sides: ["TP first", "Stopped or out of time"] },
  { kind: "short", label: "Short", hint: "A posted short: take profit before stop?", sides: ["TP first", "Stopped or out of time"] },
];
const chainKind = (k: FormKind): MarketKind => (k === "updown" ? "above" : k);
const pooled = (k: FormKind) => k !== "outperform" && k !== "fear-greed";

export function SubmitForm() {
  const { publicKey, status: walletStatus } = useWallet();
  const x = useXLogin();
  // "Make it a market" links pass the post along, and may pass terms already read from it: coin,
  // type, line, side and deadline. All of it stays editable.
  const [link, setLink] = useState("");
  const [assetQuery, setAssetQuery] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const p = q.get("post");
    if (p) setLink(p);
    const k = q.get("kind");
    if (k && TYPES.some((t) => t.kind === k)) setKind(k as FormKind);
    const a = q.get("above");
    if (a && Number(a) > 0) setAbove(a);
    // A range's upper line or a trade's stop.
    const u = q.get("upper") ?? q.get("stop");
    if (u && Number(u) > 0) setUpper(u);
    if (q.get("side") === "no") setSide("no");
    const d = Number(q.get("deadline"));
    if (d > Date.now() / 1000) setDeadline(localInput(d));
    setAssetQuery((q.get("asset") ?? "").slice(0, 16));
  }, []);
  const [post, setPost] = useState<Post | null>(null);
  const [postError, setPostError] = useState<string | null>(null);
  // Anyone can list a post; one listed by its author shows as confirmed by the creator. Compared by
  // X's numeric id like the API, since a renamed account's handle in Privy can be stale.
  const isAuthor = (a: Post["author"]) =>
    a.id && x.xId ? a.id === x.xId : !!x.handle && x.handle.toLowerCase() === a.handle.toLowerCase();
  const [quote, setQuote] = useState("");

  const [pool, setPool] = useState<PoolHit | null>(null);
  const [rival, setRival] = useState<PoolHit | null>(null);
  const [kind, setKind] = useState<FormKind>("above");
  const [upper, setUpper] = useState("");
  const [fngDay, setFngDay] = useState(() => new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10));
  const [fngNow, setFngNow] = useState<[number, number, string] | null>(null);
  useEffect(() => {
    if (kind !== "fear-greed" || fngNow) return;
    fetch("/api/fng")
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => b?.points?.length && setFngNow(b.points[b.points.length - 1]))
      .catch(() => {});
  }, [kind, fngNow]);
  const type = TYPES.find((t) => t.kind === kind)!;
  const marketKind = chainKind(kind);
  const trade = isTrade(marketKind);
  const minLiq = touchKind(marketKind) ? MIN_LIQUIDITY_HIT : MIN_LIQUIDITY;

  const [side, setSide] = useState<"yes" | "no">("yes");
  const [above, setAbove] = useState("");
  // Shown under the second line once both lines are filled in, so a disabled Submit has a reason.
  const secondProblem =
    (marketKind === "range" || isTrade(marketKind)) && Number(above) > 0 && upper.trim() ? secondLineProblem(marketKind, above.trim(), upper) : null;
  const [deadline, setDeadline] = useState(() => localInput(Math.ceil((Date.now() / 1000 + 2 * 86400) / 3600) * 3600));
  const [challengeMins, setChallengeMins] = useState(360);
  const [windowMins, setWindowMins] = useState(5);
  const [minTotal, setMinTotal] = useState<number>(DEFAULT_MIN_TOTAL);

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
        setQuote(fitBytes(body.text));
      } else setPostError(body.error);
    }, 300);
    return () => clearTimeout(t);
  }, [link]);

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

  // Fear & Greed: the market is about one UTC day and ends at 00:00 UTC after it.
  const deadlineTs = useMemo(
    () => (kind === "fear-greed" ? Date.parse(`${fngDay}T00:00:00Z`) / 1000 + 86400 : Math.floor(new Date(deadline).getTime() / 60_000) * 60),
    [deadline, kind, fngDay],
  );
  const asset = kind === "outperform" ? (pool && rival ? `${pool.symbol} vs ${rival.symbol}` : "") : kind === "fear-greed" ? "FNG" : pool?.symbol ?? "";
  const poolId = kind === "outperform" ? (pool?.coinId && rival?.coinId ? `${pool.coinId},${rival.coinId}` : "") : kind === "fear-greed" ? "fear-and-greed" : pool?.pool ?? "";
  const line = kind === "outperform" ? "1" : kind === "updown" && pool ? plain(pool.priceUsd) : above.trim();
  const ready =
    post &&
    asset &&
    poolId &&
    Number(line) > 0 &&
    ((marketKind !== "range" && !isTrade(marketKind)) || !secondLineProblem(marketKind, line, upper)) &&
    (kind !== "fear-greed" || (/^\d{1,2}$/.test(line) && Number(line) >= 1)) &&
    (kind !== "outperform" || pool?.coinId !== rival?.coinId) &&
    Number.isFinite(deadlineTs);
  // Submitting is two steps: review the exact terms, then send. Any edit drops back to step one.
  const [reviewing, setReviewing] = useState(false);
  useEffect(() => setReviewing(false), [link, quote, kind, poolId, line, upper, side, deadlineTs, challengeMins, windowMins, minTotal]); // eslint-disable-line react-hooks/exhaustive-deps
  const question = ready || (asset && Number(line) > 0) ? submissionQuestion({ kind: chainKind(kind), asset, pool: poolId, above: line, upper, deadlineTs }) : null;

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setResult(null);
    // A network failure or a non-JSON error page must not leave the form stuck on "Submitting".
    try {
      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json", ...(await x.authHeaders()) },
        body: JSON.stringify({
          post: link.trim(),
          quote,
          kind: chainKind(kind),
          asset,
          pool: poolId,
          above: line,
          ...(kind === "range" || trade ? { upper: upper.trim() } : {}),
          side,
          deadlineTs,
          challengeMins,
          windowMins,
          minTotal,
          submitter: publicKey?.toBase58(),
        }),
      });
      const body = await res.json().catch(() => ({ error: `the server answered ${res.status}; try again` }));
      if (res.ok) {
        setResult({
          ok: true,
          msg: "Sent for review. A reviewer checks the terms before it goes live; you'll see the status below.",
        });
        setReviewing(false);
        setLink("");
        setPool(null);
        setRival(null);
        setAbove("");
        setUpper("");
        loadMine();
      } else setResult({ ok: false, msg: body.error });
    } catch {
      setResult({ ok: false, msg: "Could not reach Vouchbook; check your connection and try again." });
    } finally {
      setBusy(false);
    }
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
          {post && <CreatorCheck author={post.author.handle} mine={isAuthor(post.author)} />}
          {post && (
            <label className="mt-4 block">
              <span className="label flex items-center justify-between">
                The creator&apos;s words, as shown on the market
                <span className={`num normal-case tracking-normal ${byteLength(quote) >= MAX_QUOTE_BYTES ? "text-gold" : "text-paper-3"}`}>
                  {byteLength(quote)}/{MAX_QUOTE_BYTES} bytes
                </span>
              </span>
              <textarea
                value={quote}
                onChange={(e) => setQuote(byteLength(e.target.value) > MAX_QUOTE_BYTES ? fitBytes(e.target.value) : e.target.value)}
                rows={3}
                className="mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none focus:border-paper-3"
              />
            </label>
          )}
        </Step>

        <Step n={2} title="Market type">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TYPES.map((t) => (
              <button
                key={t.kind}
                onClick={() => {
                  setKind(t.kind);
                  setSide("yes");
                }}
                className={`rounded-[4px] border px-3 py-2 text-left ${kind === t.kind ? "border-paper bg-ink-3" : "border-rule hover:border-paper-3"}`}
              >
                <span className="block text-sm text-paper">{t.label}</span>
                <span className="mt-0.5 block text-xs leading-snug text-paper-3">{t.hint}</span>
              </button>
            ))}
          </div>
        </Step>

        <Step n={3} title={kind === "outperform" ? "The two coins" : kind === "fear-greed" ? "The index" : "The token"}>
          {kind === "fear-greed" ? (
            <p className="text-sm leading-relaxed text-paper-2">
              CoinGecko&apos;s Fear &amp; Greed index, one value per day from 1 (extreme fear) to 100 (extreme greed).
              {fngNow && (
                <>
                  {" "}
                  Latest: <span className="num text-paper">{fngNow[1]}</span> ({fngNow[2].replace(/_/g, " ")}).
                </>
              )}
            </p>
          ) : (
            <>
              <PoolPicker
                key={assetQuery}
                initialQuery={assetQuery}
                value={pool}
                onPick={(p) => {
                  setPool(p);
                  if (p && !above) setAbove(plain(p.priceUsd));
                }}
                minLiq={kind === "outperform" ? 0 : minLiq}
                placeholder={kind === "outperform" ? "First coin: SOL, JUP, BONK…" : "Search a token: SOL, WIF, BONK…"}
              />
              {kind === "outperform" && (
                <div className="mt-3">
                  <PoolPicker value={rival} onPick={setRival} minLiq={0} placeholder="Second coin: ETH, BTC, WIF…" />
                </div>
              )}
              {kind === "outperform" ? (
                <p className="mt-2 text-xs text-paper-3">Resolves on CoinGecko&apos;s aggregated USD price of each coin, not a single pool.</p>
              ) : (
                pooled(kind) && (
                  <p className="mt-2 text-xs text-paper-3">
                    Pools from CoinGecko&apos;s on-chain data, deepest first. Only coins CoinGecko lists can be used, which keeps out copycat
                    tokens with the same ticker. Pools under {usdNum(minLiq)} of liquidity are refused so one trade cannot move the result
                    {minLiq > MIN_LIQUIDITY ? "; a hit or trade market is decided by a single candle, so it needs a deeper pool" : ""}.
                  </p>
                )
              )}
            </>
          )}
        </Step>

        <Step n={4} title="The call">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="label">The creator says</span>
              <div className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-rule bg-rule">
                {(["yes", "no"] as const).map((sd, k) => (
                  <button
                    key={sd}
                    onClick={() => setSide(sd)}
                    className={`py-2 text-sm ${side === sd ? "bg-paper text-ink" : "bg-ink-2 text-paper-2 hover:text-paper"}`}
                  >
                    {kind === "outperform" && pool && rival ? `${[pool.symbol, rival.symbol][k]} wins` : type.sides[k]}
                  </button>
                ))}
              </div>
            </label>
            {kind === "updown" ? (
              <div>
                <span className="label">Line</span>
                <p className="num mt-2 py-2 text-sm text-paper">{pool ? `$${plain(pool.priceUsd)}, the price now` : "Pick a token"}</p>
              </div>
            ) : kind === "outperform" ? (
              <div>
                <span className="label">Race</span>
                <p className="mt-2 py-2 text-sm text-paper-2">Price change from the end of the pre-market to the deadline</p>
              </div>
            ) : (
              <label className="block">
                <span className="label">{kind === "fear-greed" ? "Index level (1 to 99)" : kind === "range" ? "Lower line (USD)" : trade ? "Take profit (USD)" : "Price level (USD)"}</span>
                <input
                  inputMode="decimal"
                  value={above}
                  onChange={(e) => setAbove(e.target.value.replace(kind === "fear-greed" ? /[^\d]/g : /[^\d.]/g, ""))}
                  placeholder={kind === "fear-greed" ? "50" : "67.5"}
                  className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3"
                />
              </label>
            )}
            {(kind === "range" || trade) && (
              <label className="block">
                <span className="label">{kind === "range" ? "Upper line (USD)" : "Stop loss (USD)"}</span>
                <input
                  inputMode="decimal"
                  value={upper}
                  onChange={(e) => setUpper(e.target.value.replace(/[^\d.]/g, ""))}
                  placeholder={kind === "short" ? "75" : kind === "long" ? "60" : "75"}
                  className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3"
                />
                {secondProblem && <span className="mt-1 block text-xs text-fade">{secondProblem}</span>}
              </label>
            )}
            {kind === "fear-greed" ? (
              <label className="block">
                <span className="label">The day (UTC)</span>
                <input
                  type="date"
                  value={fngDay}
                  onChange={(e) => setFngDay(e.target.value)}
                  className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3 [color-scheme:inherit]"
                />
              </label>
            ) : (
              <div className="block">
                <span className="label flex items-center justify-between gap-2">
                  <label htmlFor="deadline-input">Deadline (your time)</label>
                  {/* Fast market: resolves in hours, opens after a 10-minute pre-market with a small minimum. */}
                  <span className="flex gap-1">
                    {FAST_PRESETS.map((h) => (
                      <button
                        key={h}
                        type="button"
                        title={`Fast market: deadline ${h} hours from now, 10-minute pre-market`}
                        onClick={() => {
                          setDeadline(localInput(Math.ceil((Date.now() / 1000 + h * 3600) / 300) * 300));
                          setChallengeMins(10);
                          setMinTotal(MIN_TOTALS[0]);
                        }}
                        className="rounded-full border border-rule px-2 py-0.5 normal-case tracking-normal text-paper-2 hover:border-paper-3 hover:text-paper"
                      >
                        {h}h
                      </button>
                    ))}
                  </span>
                </span>
                <input
                  id="deadline-input"
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="num mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3 [color-scheme:inherit]"
                />
              </div>
            )}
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
              <span className="mt-1.5 block text-xs leading-relaxed text-paper-3">
                Backers and faders fill the market during the pre-market; that money becomes its liquidity. A short one opens sooner but
                collects less, and if one side gets no orders, everyone is refunded.
              </span>
            </label>
            <div className="block">
              <span className="label flex items-center">
                <label htmlFor="min-total">Minimum to go live</label>
                <Info>If the pre-market collects less than this in total, or one side gets no orders, the market never opens and every order is refunded.</Info>
              </span>
              <select
                id="min-total"
                value={minTotal}
                onChange={(e) => setMinTotal(Number(e.target.value))}
                className="mt-2 w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2 text-sm outline-none focus:border-paper-3"
              >
                {MIN_TOTALS.map((m) => (
                  <option key={m} value={m}>{m} mUSDC of pre-market orders</option>
                ))}
              </select>
              <span className="mt-1.5 block text-xs leading-relaxed text-paper-3">
                The market opens only if the pre-market collects at least this much across both sides. Otherwise everyone is refunded,
                so a thin market cannot be pushed around with a few dollars.
              </span>
            </div>
            {pooled(kind) && !touchKind(marketKind) && (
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
            )}
          </div>
        </Step>
      </div>

      <aside className="lg:col-span-5">
        <div className="card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
          <p className="label">Your market</p>
          <p className="mt-3 text-lg leading-snug">
            {question ? (
              <>
                {question}{" "}
                <span className="text-paper-2">
                  {post ? `@${post.author.handle}` : "The creator"} says{" "}
                  {kind === "outperform" && pool && rival ? `${side === "yes" ? pool.symbol : rival.symbol} wins` : type.sides[side === "yes" ? 0 : 1]}.
                </span>
              </>
            ) : (
              <span className="text-paper-3">Fill in the post, market type and call.</span>
            )}
          </p>
          {question && Number.isFinite(deadlineTs) && (
            <p className="mt-3 text-xs leading-relaxed text-paper-2">
              {KIND_LABEL[chainKind(kind)]}
              {kind === "updown" ? " (line is the price when you submit)" : ""}.{" "}
              {kind === "fear-greed"
                ? `Resolves on CoinGecko's index value for ${fngDay}, published the next morning.`
                : kind === "outperform"
                  ? `Resolves on CoinGecko's aggregated prices at ${fullTime(deadlineTs)}.`
                  : trade
                    ? `Resolves on which of the two levels ${pool?.name}'s one-minute candles on CoinGecko reach first, until ${fullTime(deadlineTs)}. Neither by then is No; a candle crossing both voids the market (pre-market orders refunded, live shares not).`
                    : touchKind(marketKind)
                    ? `Resolves on every one-minute candle of ${pool?.name} on CoinGecko until ${fullTime(deadlineTs)}.`
                    : `Resolves on the ${windowMins}-minute average of ${pool?.name} on CoinGecko ending ${fullTime(deadlineTs)}.`}{" "}
              The pre-market runs for {CHALLENGE.find(([m]) => m === challengeMins)?.[1]} once it is listed, then it trades live.
            </p>
          )}
          {reviewing && question ? (
            <div className="mt-5 rounded-[6px] border border-rule bg-ink p-4">
              <p className="label">Check the terms</p>
              <dl className="mt-3 space-y-2 text-sm">
                {(
                  [
                    ["Post", post ? `@${post.author.handle}` : "n/a"],
                    ["You say", kind === "outperform" && pool && rival ? `${side === "yes" ? pool.symbol : rival.symbol} wins` : type.sides[side === "yes" ? 0 : 1]],
                    ["Price source", kind === "fear-greed" ? "CoinGecko Fear & Greed index" : kind === "outperform" ? "CoinGecko aggregated prices" : (pool?.name ?? "n/a")],
                    ["Deadline", fullTime(deadlineTs)],
                    ["Pre-market", CHALLENGE.find(([m]) => m === challengeMins)?.[1] ?? `${challengeMins} minutes`],
                    ["Minimum to go live", `${minTotal} mUSDC`],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4">
                    <dt className="text-paper-3">{k}</dt>
                    <dd className="num text-right text-paper">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs leading-relaxed text-paper-3">
                Once the market opens, these terms are written on chain and cannot change. A reviewer may still correct the quote, the
                price line or the pre-market length before approving, and will tell you if they do.
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  disabled={!ready || busy || (x.enabled && !x.handle)}
                  onClick={submit}
                  className="flex-1 rounded-[4px] bg-back py-3 text-sm font-semibold text-on-accent disabled:opacity-40"
                >
                  {busy ? "Submitting…" : "Submit for review"}
                </button>
                <button
                  disabled={busy}
                  onClick={() => setReviewing(false)}
                  className="rounded-[4px] border border-rule px-4 py-3 text-sm text-paper-2 hover:border-paper-3 disabled:opacity-40"
                >
                  Edit
                </button>
              </div>
            </div>
          ) : (
            <button
              disabled={!ready || busy || (x.enabled && !x.handle)}
              onClick={() => {
                setResult(null);
                setReviewing(true);
              }}
              className="mt-5 w-full rounded-[4px] bg-back py-3 text-sm font-semibold text-on-accent disabled:opacity-40"
            >
              Review and submit
            </button>
          )}
          {x.enabled && !x.handle && <p className="mt-3 text-sm text-gold">Connect your X account to create a market.</p>}
          {result && <p className={`mt-3 text-sm ${result.ok ? "text-paper-2" : "text-fade"}`}>{result.msg}</p>}
          <p className="mt-4 text-xs leading-relaxed text-paper-3">
            A reviewer checks every market before it goes live: that the post really makes this call, and that the terms are fair to
            both sides. Jokes, sarcasm and offhand posts are turned down. Your X handle is shown on the market as the one who listed it.
            By submitting you agree to the{" "}
            <Link href="/terms" className="underline underline-offset-2 hover:text-paper-2">
              Terms of Use
            </Link>
            .
          </p>
        </div>

      </aside>

      {/* Below the whole form, not under the sticky card: the card would slide over it while scrolling. */}
      <section className="lg:col-span-12">
        <h2 className="label border-b border-rule pb-3">Your submissions</h2>
        {!publicKey ? (
          <p className="mt-3 text-sm text-paper-2">{walletStatus === "none" ? "Connect a wallet to see your submissions." : "Setting up your wallet…"}</p>
        ) : !mine || mine.length === 0 ? (
          <p className="mt-3 text-sm text-paper-2">Nothing submitted from this wallet yet.</p>
        ) : (
          <ul className="divide-y divide-rule">
            {mine.map((s) => (
              <li key={s.id} className="py-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span>
                    @{s.handle}: {submissionQuestion(s)} {s.side === "yes" ? "Yes" : "No"}
                  </span>
                  <StatusChip s={s} />
                </div>
                <p className="num mt-1 text-xs text-paper-3">deadline {shortTime(s.deadlineTs)}</p>
                {s.status === "rejected" && <p className="mt-1 text-xs text-fade">{s.reason}</p>}
                {s.status === "failed" && <p className="mt-1 text-xs text-fade">Could not open: {s.error}</p>}
                {s.status === "listed" && (
                  <span className="mt-1 flex gap-4">
                    <Link href={marketPath(s.takeId!)} className="text-xs text-back underline underline-offset-2">
                      Open market #{s.takeId}
                    </Link>
                    <ShareLink
                      path={marketPath(s.takeId!)}
                      text={`New market on Vouchbook: ${submissionQuestion(s)} @${s.handle} says ${s.side === "yes" ? "Yes" : "No"}. Back or fade:`}
                    />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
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

/** Token search over CoinGecko's on-chain pools. Coins CoinGecko does not list, and thin pools, cannot be picked. */
function PoolPicker({
  value,
  onPick,
  minLiq,
  placeholder,
  initialQuery = "",
}: {
  value: PoolHit | null;
  onPick: (p: PoolHit | null) => void;
  minLiq: number;
  placeholder: string;
  initialQuery?: string;
}) {
  const [q, setQ] = useState(initialQuery);
  const [pools, setPools] = useState<PoolHit[] | null>(null);
  useEffect(() => {
    setPools(null);
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/tokens?q=${encodeURIComponent(q.trim())}`);
      setPools(res.ok ? (await res.json()).pools : []);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  if (value) {
    return (
      <div className="card flex items-center justify-between gap-3 p-3">
        <PoolLine p={value} />
        <button onClick={() => onPick(null)} className="text-xs text-paper-2 underline underline-offset-2">
          change
        </button>
      </div>
    );
  }
  return (
    <>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-[4px] border border-rule bg-ink-2 px-3 py-2.5 text-sm outline-none placeholder:text-paper-3 focus:border-paper-3"
      />
      {pools && (
        <ul className="card mt-2 divide-y divide-rule">
          {pools.length === 0 && <li className="p-3 text-sm text-paper-2">No Solana pools found.</li>}
          {pools.map((p) => {
            const thin = p.liquidityUsd < minLiq;
            const unlisted = !p.coinId;
            return (
              <li key={p.pool}>
                <button
                  disabled={thin || unlisted}
                  onClick={() => {
                    onPick(p);
                    setQ("");
                  }}
                  className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-ink-3 disabled:opacity-50"
                >
                  <PoolLine p={p} />
                  {unlisted ? <span className="shrink-0 text-xs text-fade">not a listed coin</span> : thin && <span className="shrink-0 text-xs text-paper-3">too thin</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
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
          <p className="text-sm text-paper-2">
            Connect X to list a call. Anyone can list a public post; list one of your own and it shows as confirmed by the creator.
          </p>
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

/** Whether the connected X account wrote the post: if so, the market is confirmed by the creator; if not, it is a community listing. */
function CreatorCheck({ author, mine }: { author: string; mine: boolean }) {
  const x = useXLogin();
  if (!x.enabled || !x.handle) return null;
  return mine ? (
    <p className="mt-3 rounded-[6px] border border-back/40 bg-back/10 px-4 py-3 text-sm text-paper">
      <span className="font-medium text-back">✓ You wrote this post.</span> The market will show as confirmed by the creator.
    </p>
  ) : (
    <p className="mt-3 rounded-[6px] border border-rule bg-ink-2 px-4 py-3 text-sm text-paper-2">
      This is @{author}&apos;s post, and you are listing it as @{x.handle}. The market will say you listed it and that @{author} has
      not confirmed it. A reviewer checks that the post is a real call, not a joke, and that the terms match what @{author} said. If
      @{author} lists it later, it shows as confirmed by the creator.
    </p>
  );
}
