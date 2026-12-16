"use client";
import { marketPath } from "@/lib/market-path";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminCalls } from "./admin-calls";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { isTrade, KIND_LABEL, MIN_LIVE_SECS_AT_LAUNCH, touchKind, tradeProblem, usesPool, type MarketKind } from "@backtake/shared";
import { submissionQuestion } from "@/lib/submission-text";
import { connection, explorer, registryReader } from "@/lib/chain";
import { valueText } from "@/lib/market-text";
import { ago, countdown, fullTime, musdc, shortAddr, shortTime, usd, usdNum } from "@/lib/format";
import { questionOf, type Take } from "@/lib/takes";
import { useNow, useTakes } from "@/lib/use-takes";
import { useXLogin } from "@/lib/x-login";
import { refreshModeration } from "@/lib/use-moderation";
import { PHASE_LABEL, PHASE_TONE } from "./phase";

interface Submission {
  id: string;
  createdAt: number;
  status: "pending" | "approved" | "listed" | "rejected" | "failed";
  submitter: string | null;
  submittedBy?: string | null;
  byCreator?: boolean;
  handle: string;
  post: string;
  quote: string;
  asset: string;
  network: string;
  pool: string;
  poolName: string;
  liquidityUsd: number;
  kind?: MarketKind;
  above: string;
  upper?: string;
  side: "yes" | "no";
  deadlineTs: number;
  challengeSecs: number;
  windowSecs: number;
  minTotal: number;
  snapshot: { text: string; likes: number; replies: number; createdAt: string; author: { name: string; avatar: string | null; verified: boolean } };
  reviewedAt?: number;
  reviewedBy?: string;
  edits?: string[];
  reason?: string;
  takeId?: number;
  error?: string;
}

interface Moderation {
  hidden: { takeId: number; reason: string; by: string; at: number }[];
  cancels: { takeId: number; reason: string; requestedBy: string; requestedAt: number; status: "pending" | "done" | "failed"; error?: string }[];
  featured: number[];
}
type Moderate = (takeId: number, action: "hide" | "unhide" | "feature" | "unfeature" | "cancel") => Promise<void>;

type Tab = "overview" | "queue" | "calls" | "markets" | "decided" | "feedback";

interface FeedbackRow {
  id: string;
  at: number;
  kind: "bug" | "idea" | "market" | "other";
  message: string;
  contact: string;
  xHandle: string | null;
  page: string;
  done?: boolean;
}
const KEY = "vouchbook-review-token";
const KEEPER_STALE_SECS = 90;
const LOW_SOL = 0.5;
const REASONS = [
  "Not a price call we can resolve",
  "Reads as a joke or sarcasm, not a serious call",
  "The side does not match what the creator said",
  "The price line or deadline does not match the post",
  "The quote changes what the creator said",
  "Duplicate of a listed market",
  "Too close to the deadline to run a fair pre-market",
];

/** Opening as submitted would leave too little live trading: approve with a shorter pre-market, or reject. */
const fits = (s: Submission, challengeSecs: number, now: number) =>
  s.deadlineTs - s.windowSecs - (now + 60 + challengeSecs) >= MIN_LIVE_SECS_AT_LAUNCH + 300;

/**
 * The admin dashboard: what needs attention, the review queue, and every market on chain. Admins
 * get in with an allowlisted X login (ADMIN_X_HANDLES) or the review token.
 */
export function AdminDashboard() {
  const x = useXLogin();
  const [token, setToken] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [me, setMe] = useState<string | null | undefined>(undefined);
  const [rows, setRows] = useState<Submission[] | null>(null);
  const [keeperSeen, setKeeperSeen] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<FeedbackRow[] | null>(null);
  const [mod, setMod] = useState<Moderation>({ hidden: [], cancels: [], featured: [] });
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");

  useEffect(() => {
    try {
      setToken(localStorage.getItem(KEY));
    } catch {
      setToken(null);
    }
  }, []);

  const headers = useCallback(
    async (extra: Record<string, string> = {}) => {
      const h: Record<string, string> = { ...extra, ...(await x.authHeaders()) };
      if (token) h.authorization = `Bearer ${token}`;
      return h;
    },
    [token, x.authHeaders], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const load = useCallback(async () => {
    const h = await headers();
    const res = await fetch("/api/review", { headers: h });
    const body = await res.json();
    if (res.ok) {
      setMe(body.reviewer);
      setRows(body.submissions);
      setKeeperSeen(body.keeperSeenAt);
      setError(null);
      const [m, f] = await Promise.all(
        ["/api/review/moderate", "/api/feedback"].map((u) => fetch(u, { headers: h }).then((r) => (r.ok ? r.json() : null)).catch(() => null)),
      );
      if (m) setMod(m);
      if (f) setFeedback(f.feedback);
    } else {
      setMe(null);
      if (res.status === 401 && token) {
        setError("That token was not accepted.");
        setToken(null);
        try {
          localStorage.removeItem(KEY);
        } catch {}
      }
    }
  }, [headers, token]);

  useEffect(() => {
    if (!x.ready) return;
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load, x.ready]);

  const act = async (id: string, body: Record<string, unknown>) => {
    const res = await fetch("/api/review", { method: "POST", headers: await headers({ "content-type": "application/json" }), body: JSON.stringify({ id, ...body }) });
    const out = await res.json();
    setError(res.ok ? null : out.error);
    await load();
    return res.ok;
  };

  const moderate: Moderate = async (takeId, action) => {
    const reason =
      action === "unhide" || action === "feature" || action === "unfeature"
        ? ""
        : window.prompt(
            action === "cancel"
              ? `Cancel market #${takeId}? Every pre-market order is refunded in full when the pre-market ends. This cannot be undone. Reason shown on the market:`
              : `Hide market #${takeId} from listings? It stays on chain and still resolves. Reason shown on the market:`,
          );
    if (reason === null) return;
    const res = await fetch("/api/review/moderate", {
      method: "POST",
      headers: await headers({ "content-type": "application/json" }),
      body: JSON.stringify({ takeId, action, reason }),
    });
    const out = await res.json();
    setError(res.ok ? null : out.error);
    if (res.ok) setMod(out);
    refreshModeration();
  };

  const markFeedback = async (id: string, done: boolean) => {
    await fetch("/api/feedback", { method: "PATCH", headers: await headers({ "content-type": "application/json" }), body: JSON.stringify({ id, done }) });
    await load();
  };

  if (me === undefined) return <p className="label">Checking access…</p>;
  if (me === null)
    return (
      <Gate
        x={x}
        draft={draft}
        setDraft={setDraft}
        error={error}
        onToken={(t) => {
          try {
            localStorage.setItem(KEY, t);
          } catch {}
          setToken(t);
        }}
      />
    );

  return (
    <Dashboard
      me={me}
      rows={rows}
      keeperSeen={keeperSeen}
      error={error}
      tab={tab}
      setTab={setTab}
      act={act}
      mod={mod}
      moderate={moderate}
      feedback={feedback}
      markFeedback={markFeedback}
      signOut={() => {
        try {
          localStorage.removeItem(KEY);
        } catch {}
        setToken(null);
        setMe(null);
        if (me.startsWith("@")) x.logout();
      }}
    />
  );
}

function Gate({ x, draft, setDraft, error, onToken }: { x: ReturnType<typeof useXLogin>; draft: string; setDraft: (s: string) => void; error: string | null; onToken: (t: string) => void }) {
  return (
    <div className="max-w-md">
      <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
      <p className="mt-2 text-sm text-paper-2">Review market requests and watch the keeper. Admins only.</p>
      {x.enabled && (
        <div className="card mt-6 p-5">
          {x.handle ? (
            <p className="text-sm text-paper-2">
              Logged in as <span className="text-paper">@{x.handle}</span>, which is not an admin account. Ask for it to be added to{" "}
              <code className="num text-xs">ADMIN_X_HANDLES</code>, or use the token below.
            </p>
          ) : (
            <>
              <p className="text-sm text-paper-2">Admins log in with their X account.</p>
              <button onClick={x.login} className="mt-3 rounded-[4px] bg-paper px-4 py-2 text-sm font-semibold text-ink">
                Log in with X
              </button>
            </>
          )}
        </div>
      )}
      <form
        className="card mt-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) onToken(draft.trim());
        }}
      >
        <p className="text-sm text-paper-2">{x.enabled ? "Or use the review token." : "Enter the review token."}</p>
        <input
          type="password"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="num mt-3 w-full rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
        />
        <button className="mt-3 rounded-[4px] border border-rule px-4 py-2 text-sm text-paper-2 hover:border-paper-3">Open dashboard</button>
        {error && <p className="mt-2 text-sm text-fade">{error}</p>}
      </form>
    </div>
  );
}

interface Wallets {
  curator: string;
  resolver: string;
  curatorSol: number;
  resolverSol: number;
}

function useWallets(): Wallets | null {
  const [w, setW] = useState<Wallets | null>(null);
  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const reg = registryReader();
        const [pda] = PublicKey.findProgramAddressSync([new TextEncoder().encode("config")], reg.programId);
        const c = await reg.account.config.fetch(pda);
        const [a, b] = await Promise.all([connection().getBalance(c.curator), connection().getBalance(c.resolver)]);
        if (live) setW({ curator: c.curator.toBase58(), resolver: c.resolver.toBase58(), curatorSol: a / 1e9, resolverSol: b / 1e9 });
      } catch {
        // RPC hiccup: keep the last reading.
      }
    };
    read();
    const t = setInterval(read, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return w;
}

interface Alert {
  tone: "fade" | "gold";
  text: string;
  href?: string;
  tab?: Tab;
}

function alertsFor(rows: Submission[], takes: Take[], keeperSeen: number | null, wallets: Wallets | null, now: number, mod: Moderation): Alert[] {
  const out: Alert[] = [];
  for (const c of mod.cancels.filter((x) => x.status === "failed"))
    out.push({ tone: "fade", text: `Cancelling #${c.takeId} failed on chain: ${c.error}. Hide it instead if it must come down.`, tab: "markets" });
  if (!keeperSeen || now - keeperSeen > KEEPER_STALE_SECS)
    out.push({ tone: "fade", text: keeperSeen ? `The keeper last checked in ${ago(keeperSeen, now)}. Approved markets will not open, launch or resolve until it is back.` : "The keeper has not checked in since this server started. Approved markets will not open until it does." });
  if (wallets && wallets.curatorSol < LOW_SOL) out.push({ tone: "gold", text: `The curator wallet has ${wallets.curatorSol.toFixed(2)} SOL. Opening a market costs rent; top it up.` });
  for (const t of takes) {
    if (t.phase === "launching" && now - t.commitEndTs > 120)
      out.push({ tone: "fade", text: `#${t.id} ${t.asset}: pre-market ended ${ago(t.commitEndTs, now)} and it has not opened. It must launch before ${shortTime(t.tradingEndTs - MIN_LIVE_SECS_AT_LAUNCH)} or it can only be refunded.`, href: marketPath(t) });
    if (t.phase === "resolving" && now - t.deadlineTs > 600)
      out.push({ tone: "fade", text: `#${t.id} ${t.asset}: deadline passed ${ago(t.deadlineTs, now)} and it is not resolved yet.`, href: marketPath(t) });
  }
  for (const s of rows) {
    if (s.status === "failed") out.push({ tone: "fade", text: `Request from @${s.handle} (${s.asset}) failed to open: ${s.error}`, tab: "queue" });
    if (s.status === "pending" && !fits(s, s.challengeSecs, now))
      out.push({ tone: "gold", text: `Request from @${s.handle} (${s.asset}) can no longer open with its ${Math.round(s.challengeSecs / 60)} minute pre-market. Shorten it or reject.`, tab: "queue" });
  }
  return out;
}

function Dashboard({
  me,
  rows,
  keeperSeen,
  error,
  tab,
  setTab,
  act,
  mod,
  moderate,
  feedback,
  markFeedback,
  signOut,
}: {
  me: string;
  rows: Submission[] | null;
  keeperSeen: number | null;
  error: string | null;
  tab: Tab;
  setTab: (t: Tab) => void;
  act: (id: string, body: Record<string, unknown>) => Promise<boolean>;
  mod: Moderation;
  moderate: Moderate;
  feedback: FeedbackRow[] | null;
  markFeedback: (id: string, done: boolean) => Promise<void>;
  signOut: () => void;
}) {
  const now = useNow();
  const { takes } = useTakes();
  const wallets = useWallets();
  const all = rows ?? [];
  const queue = all.filter((r) => r.status === "pending" || r.status === "failed");
  const decided = all.filter((r) => r.status !== "pending" && r.status !== "failed");
  const alerts = useMemo(() => alertsFor(all, takes ?? [], keeperSeen, wallets, now, mod), [all, takes, keeperSeen, wallets, now, mod]);
  const keeperOk = !!keeperSeen && now - keeperSeen <= KEEPER_STALE_SECS;

  const tabs: [Tab, string, number | null][] = [
    ["overview", "Overview", alerts.length || null],
    ["queue", "Queue", queue.length],
    ["calls", "Logged calls", null],
    ["markets", "Markets", takes?.length ?? null],
    ["decided", "Decided", decided.length],
    ["feedback", "Feedback", feedback ? feedback.filter((f) => !f.done).length : null],
  ];

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
          <p className="mt-2 text-sm text-paper-2">
            Signed in {me === "token" ? "with the review token" : `as ${me}`} ·{" "}
            <button onClick={signOut} className="underline underline-offset-2 hover:text-paper">
              sign out
            </button>
          </p>
        </div>
        <span className={`label flex items-center gap-2 ${keeperOk ? "text-back" : "text-fade"}`}>
          <span className={`inline-block size-1.5 rounded-full bg-current ${keeperOk ? "pulse-dot" : ""}`} />
          Keeper {keeperOk ? `online · checked in ${ago(keeperSeen!, now)}` : "offline"}
        </span>
      </header>

      <div className="mt-8 flex flex-wrap gap-2 border-b border-rule pb-4">
        {tabs.map(([t, label, n]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full border px-3 py-1.5 text-xs ${tab === t ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`}
          >
            {label} {n !== null && <span className="num opacity-60">{n}</span>}
          </button>
        ))}
      </div>
      {error && <p className="mt-4 text-sm text-fade">{error}</p>}

      <div className="mt-6">
        {tab === "overview" && <Overview rows={all} takes={takes} wallets={wallets} alerts={alerts} setTab={setTab} now={now} />}
        {tab === "queue" &&
          (!rows ? (
            <p className="label">Loading…</p>
          ) : queue.length === 0 ? (
            <p className="text-sm text-paper-2">Nothing waiting. New requests show up here within 15 seconds.</p>
          ) : (
            <ul className="space-y-4">
              {queue.map((s) => (
                <Request key={s.id} s={s} act={act} now={now} />
              ))}
            </ul>
          ))}
        {tab === "calls" && <AdminCalls now={now} />}
        {tab === "markets" && <MarketsTable takes={takes} now={now} mod={mod} moderate={moderate} />}
        {tab === "decided" && <DecidedTable rows={decided} />}
        {tab === "feedback" && <FeedbackList rows={feedback} mark={markFeedback} now={now} />}
      </div>
    </div>
  );
}

function Overview({ rows, takes, wallets, alerts, setTab, now }: { rows: Submission[]; takes: Take[] | null; wallets: Wallets | null; alerts: Alert[]; setTab: (t: Tab) => void; now: number }) {
  const pending = rows.filter((r) => r.status === "pending");
  const oldest = pending.length ? Math.min(...pending.map((r) => r.createdAt)) : null;
  const listed = rows.filter((r) => r.status === "listed").length;
  const rejected = rows.filter((r) => r.status === "rejected").length;
  const decided = listed + rejected;
  const byCreator = rows.filter((r) => r.byCreator).length;
  const open = takes?.filter((t) => ["challenge", "launching", "live", "observing", "resolving"].includes(t.phase)) ?? [];
  const pre = open.filter((t) => t.phase === "challenge" || t.phase === "launching").length;
  const live = open.filter((t) => t.phase === "live").length;
  const volume = takes?.reduce((n, t) => n + t.backTotal + t.fadeTotal, 0) ?? null;
  const resolved = takes?.filter((t) => t.resolution) ?? [];
  const called = resolved.filter((t) => t.resolution!.outcome === t.creatorSide).length;

  return (
    <div>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule md:grid-cols-4">
        <Tile k="To review" v={String(pending.length)} hint={oldest ? `oldest waiting ${ago(oldest, now)}` : "queue is empty"} tone={pending.length ? "gold" : undefined} />
        <Tile k="Markets open" v={takes ? String(open.length) : "…"} hint={takes ? `${pre} in pre-market, ${live} live` : undefined} />
        <Tile k="Pre-market volume" v={volume !== null ? musdc(Math.round(volume)) : "…"} hint={takes ? `${takes.length} markets all time` : undefined} />
        <Tile
          k="Curator wallet"
          v={wallets ? `${wallets.curatorSol.toFixed(2)} SOL` : "…"}
          hint={wallets ? `${shortAddr(wallets.curator)}${wallets.resolver === wallets.curator ? ", also the resolver" : `, resolver ${wallets.resolverSol.toFixed(2)} SOL`}` : undefined}
          tone={wallets && wallets.curatorSol < LOW_SOL ? "fade" : undefined}
        />
        <Tile k="Approval rate" v={decided ? `${Math.round((listed / decided) * 100)}%` : "n/a"} hint={`${listed} listed, ${rejected} rejected`} />
        <Tile k="From the creator" v={rows.length ? `${Math.round((byCreator / rows.length) * 100)}%` : "n/a"} hint="requests made by the post's author" />
        <Tile k="Resolved" v={takes ? String(resolved.length) : "…"} hint={resolved.length ? `creators called ${called} of ${resolved.length}` : undefined} />
        <Tile k="Failed to open" v={String(rows.filter((r) => r.status === "failed").length)} hint="approve again to retry" />
      </dl>

      <section className="mt-8">
        <h2 className="label border-b border-rule pb-3">Needs attention</h2>
        {alerts.length === 0 ? (
          <p className="mt-4 text-sm text-paper-2">All clear. The keeper is online and every market is on schedule.</p>
        ) : (
          <ul className="mt-2 divide-y divide-rule">
            {alerts.map((a, i) => (
              <li key={i} className="flex items-start gap-3 py-3 text-sm">
                <span className={`mt-1.5 inline-block size-1.5 shrink-0 rounded-full ${a.tone === "fade" ? "bg-fade" : "bg-gold"}`} />
                <span className="flex-1 text-paper-2">{a.text}</span>
                {a.href && (
                  <Link href={a.href} className="shrink-0 text-paper underline underline-offset-2">
                    Open
                  </Link>
                )}
                {a.tab && (
                  <button onClick={() => setTab(a.tab!)} className="shrink-0 text-paper underline underline-offset-2">
                    Go to queue
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

interface PoolNow {
  priceUsd: number;
  liquidityUsd: number;
}

function usePoolNow(network: string, pool: string): PoolNow | null | undefined {
  const [p, setP] = useState<PoolNow | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    if (!pool) return;
    fetch(`/api/pool?network=${network}&pool=${pool}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => live && setP(b && Number.isFinite(b.priceUsd) ? b : null))
      .catch(() => live && setP(null));
    return () => {
      live = false;
    };
  }, [network, pool]);
  return p;
}

const PRE_MARKET_CHOICES = [10, 30, 60, 180, 360, 1440];

function Request({ s, act, now }: { s: Submission; act: (id: string, body: Record<string, unknown>) => Promise<boolean>; now: number }) {
  const pool = usePoolNow(s.network ?? "solana", usesPool(s.kind ?? "above") ? s.pool : "");
  const [editing, setEditing] = useState(false);
  const [quote, setQuote] = useState(s.quote);
  const [above, setAbove] = useState(s.above);
  const [mins, setMins] = useState(Math.round(s.challengeSecs / 60));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const challengeSecs = editing ? mins * 60 : s.challengeSecs;
  const ok = fits(s, challengeSecs, now);
  const line = Number(editing ? above : s.above);
  const minLiq = s.kind && touchKind(s.kind) ? 500_000 : 50_000;
  const gap = pool && line > 0 ? (line - pool.priceUsd) / pool.priceUsd : null;
  // A trade's stop can be crossed while it waits for review; the keeper would refuse it then.
  const tradeIssue = pool && s.kind && isTrade(s.kind) ? tradeProblem(s.kind, line, Number(s.upper), pool.priceUsd) : null;
  const choices = [...new Set([...PRE_MARKET_CHOICES, Math.round(s.challengeSecs / 60)])].sort((a, b) => a - b);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    await act(s.id, body);
    setBusy(false);
  };

  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-medium">
            {submissionQuestion(s)}
          </p>
          <p className="mt-1 text-sm text-paper-2">
            {KIND_LABEL[s.kind ?? "above"]} · @{s.handle} says <span className={s.side === "yes" ? "text-back" : "text-fade"}>{s.side === "yes" ? "Yes" : "No"}</span> · {s.poolName} ·{" "}
            {Math.round(s.challengeSecs / 60)} min pre-market · {s.windowSecs / 60} min resolution average · {s.minTotal} mUSDC to go live
          </p>
          <p className="mt-2">
            {s.byCreator ? (
              <Badge tone="back">✓ From the creator, verified with X</Badge>
            ) : s.submittedBy ? (
              <Badge tone="gold">Community: @{s.submittedBy}</Badge>
            ) : (
              <Badge>Community: not logged in</Badge>
            )}
          </p>
          {!s.byCreator && (
            <p className="mt-2 max-w-xl text-xs leading-relaxed text-gold">
              Listed by someone other than @{s.handle}. Read the post: is it a serious call and not a joke, and do the side, line
              and deadline match what @{s.handle} actually said?
            </p>
          )}
        </div>
        <span className="num text-xs text-paper-3">
          {s.submitter ? `wallet ${shortAddr(s.submitter)}` : "no wallet"} · {ago(s.createdAt, now)}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-[6px] border border-rule p-4">
          <div className="flex items-center gap-2">
            {s.snapshot.author.avatar && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.snapshot.author.avatar} alt="" width={28} height={28} className="rounded-full" />
            )}
            <span className="text-sm">{s.snapshot.author.name}</span>
            {s.snapshot.author.verified && <span className="text-xs text-back">✓</span>}
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{s.snapshot.text}</p>
          <p className="num mt-2 text-xs text-paper-3">
            {s.snapshot.likes.toLocaleString()} likes · {s.snapshot.replies.toLocaleString()} replies ·{" "}
            <a href={s.post} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              open on X ↗
            </a>
          </p>
        </div>

        <div className="text-sm">
          <p className="label">Checks</p>
          <ul className="mt-2 space-y-1.5">
            {usesPool(s.kind ?? "above") ? (
              <>
                <Check ok={pool ? pool.liquidityUsd >= minLiq : null}>
                  Pool liquidity {pool ? usdNum(pool.liquidityUsd) : pool === null ? "unavailable" : "…"} (minimum {usdNum(minLiq)})
                </Check>
                {tradeIssue && <Check ok={false}>{tradeIssue}</Check>}
                <Check ok={gap === null ? null : Math.abs(gap) <= 0.25}>
                  {gap === null
                    ? pool === null
                      ? "Current price unavailable"
                      : "Reading the current price…"
                    : `${s.asset} is ${usdNum(pool!.priceUsd)} now, the line is ${Math.abs(gap * 100).toFixed(1)}% ${gap >= 0 ? "above" : "below"} it`}
                </Check>
              </>
            ) : (
              <Check ok={null}>Resolves on CoinGecko {s.kind === "fear-greed" ? "Fear & Greed index" : "aggregated coin prices"}; no pool to check</Check>
            )}
            <Check ok={ok}>
              {ok
                ? `Approved now, the pre-market ends about ${shortTime(now + 60 + challengeSecs)}`
                : "The pre-market no longer fits before the deadline. Shorten it below or reject"}
            </Check>
            <Check ok={null}>The quote is the creator&apos;s words and the post really makes this call</Check>
          </ul>
          {!editing && <p className="mt-3 font-serif text-base italic leading-snug text-paper-2">“{s.quote}”</p>}
        </div>
      </div>

      {editing && (
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-[6px] border border-rule p-4 md:grid-cols-[1fr_auto_auto]">
          <label className="text-sm">
            <span className="label block">Quote shown on the market</span>
            <textarea
              value={quote}
              onChange={(e) => setQuote(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
            />
          </label>
          <label className="text-sm">
            <span className="label block">Price line ($)</span>
            <input
              value={above}
              onChange={(e) => setAbove(e.target.value)}
              inputMode="decimal"
              className="num mt-1 w-32 rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
            />
          </label>
          <label className="text-sm">
            <span className="label block">Pre-market</span>
            <select
              value={mins}
              onChange={(e) => setMins(Number(e.target.value))}
              className="mt-1 block rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
            >
              {choices.map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${m} min`}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {s.status === "failed" && <p className="mt-3 text-sm text-fade">Opening failed: {s.error}. Approve again to retry, or reject.</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          disabled={busy || !ok}
          onClick={() => run(editing ? { action: "approve", quote, above, challengeMins: mins } : { action: "approve" })}
          className="rounded-[4px] bg-back px-4 py-2 text-sm font-semibold text-on-accent disabled:opacity-40"
        >
          {editing ? "Approve with changes" : "Approve and list"}
        </button>
        <button onClick={() => setEditing(!editing)} className="rounded-[4px] border border-rule px-4 py-2 text-sm text-paper-2 hover:border-paper-3">
          {editing ? "Discard changes" : "Edit first"}
        </button>
        {!rejecting && (
          <button onClick={() => setRejecting(true)} className="rounded-[4px] border border-rule px-4 py-2 text-sm text-paper-2 hover:border-paper-3">
            Reject…
          </button>
        )}
      </div>

      {rejecting && (
        <div className="mt-3 rounded-[6px] border border-fade/40 p-4">
          <p className="label">Reason the requester sees</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button
                key={r}
                onClick={() => setReason(r)}
                className={`rounded-full border px-3 py-1 text-xs ${reason === r ? "border-fade text-fade" : "border-rule text-paper-2 hover:border-paper-3"}`}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Or write your own"
              className="min-w-0 flex-1 rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
            />
            <button
              disabled={busy || !reason.trim()}
              onClick={() => run({ action: "reject", reason })}
              className="rounded-[4px] border border-fade/60 px-4 py-2 text-sm text-fade disabled:opacity-40"
            >
              Reject
            </button>
            <button onClick={() => setRejecting(false)} className="px-2 text-sm text-paper-3 hover:text-paper">
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

const STAGES = [
  ["all", "All", () => true],
  ["open", "Open", (t: Take) => t.phase === "challenge" || t.phase === "launching" || t.phase === "live"],
  ["settling", "Settling", (t: Take) => t.phase === "observing" || t.phase === "resolving"],
  ["resolved", "Resolved", (t: Take) => t.phase === "resolved"],
  ["ended", "Refunded or cancelled", (t: Take) => t.phase === "refunded" || t.phase === "cancelled" || t.phase === "void"],
] as const;
type Stage = (typeof STAGES)[number][0];
type Shown = "all" | "visible" | "hidden" | "featured";

function MarketsTable({ takes, now, mod, moderate }: { takes: Take[] | null; now: number; mod: Moderation; moderate: Moderate }) {
  const [stage, setStage] = useState<Stage>("all");
  const [shown, setShown] = useState<Shown>("all");
  const [q, setQ] = useState("");
  if (!takes) return <p className="label">Loading markets from chain…</p>;
  if (!takes.length) return <p className="text-sm text-paper-2">No markets on chain yet.</p>;

  const isHidden = (t: Take) => mod.hidden.some((h) => h.takeId === t.id);
  const SHOWN: [Shown, string, (t: Take) => boolean][] = [
    ["all", "Any", () => true],
    ["visible", "Visible", (t) => !isHidden(t)],
    ["hidden", "Hidden", isHidden],
    ["featured", "Featured", (t) => mod.featured.includes(t.id)],
  ];
  // "39", "#39", "@zaynnode" or "sol" all find their market.
  const needle = q.trim().toLowerCase().replace(/^[#@$]/, "");
  const matches = (t: Take) => !needle || String(t.id) === needle || t.handle.toLowerCase().includes(needle) || t.asset.toLowerCase().includes(needle);
  const inStage = STAGES.find(([k]) => k === stage)![2];
  const inShown = SHOWN.find(([k]) => k === shown)![2];
  const rows = takes.filter((t) => inStage(t) && inShown(t) && matches(t)).sort((a, b) => b.id - a.id);
  // Each chip counts what it would show with the other filters as they are.
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs ${on ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {STAGES.map(([k, label, f]) => (
          <button key={k} onClick={() => setStage(k)} className={chip(stage === k)}>
            {label} <span className="num opacity-60">{takes.filter((t) => f(t) && inShown(t) && matches(t)).length}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {SHOWN.map(([k, label, f]) => (
          <button key={k} onClick={() => setShown(k)} className={chip(shown === k)}>
            {label} <span className="num opacity-60">{takes.filter((t) => f(t) && inStage(t) && matches(t)).length}</span>
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search #id, @handle or coin"
          aria-label="Search markets"
          className="ml-auto w-56 rounded-[4px] border border-rule bg-ink-2 px-3 py-1.5 text-xs outline-none placeholder:text-paper-3 focus:border-paper-3"
        />
      </div>
      {rows.length ? (
        <MarketRows takes={rows} now={now} mod={mod} moderate={moderate} />
      ) : (
        <p className="text-sm text-paper-2">No markets match these filters.</p>
      )}
    </div>
  );
}

function MarketRows({ takes, now, mod, moderate }: { takes: Take[]; now: number; mod: Moderation; moderate: Moderate }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="label text-left">
            <th className="py-2 pr-3 font-normal">#</th>
            <th className="py-2 font-normal">Market</th>
            <th className="py-2 font-normal">Status</th>
            <th className="py-2 text-right font-normal">Pre-market</th>
            <th className="py-2 text-right font-normal">Deadline</th>
            <th className="py-2 text-right font-normal">Result</th>
            <th className="py-2 pl-4 text-right font-normal">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {takes.map((t) => (
            <tr key={t.id} className="align-top">
              <td className="num py-3 pr-3 text-paper-3">{t.id}</td>
              <td className="py-3 pr-4">
                <Link href={marketPath(t)} className="hover:underline">
                  {questionOf(t, usd, shortTime)}
                </Link>
                <p className="mt-0.5 text-xs text-paper-3">
                  @{t.handle} says {t.creatorSide === "yes" ? "Yes" : "No"} ·{" "}
                  <a href={explorer("address", t.betVault)} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    vault ↗
                  </a>
                </p>
              </td>
              <td className={`label py-3 ${PHASE_TONE[t.phase]}`}>{PHASE_LABEL[t.phase]}</td>
              <td className="num py-3 text-right">
                <span className="text-back">{Math.round(t.backTotal)}</span> / <span className="text-fade">{Math.round(t.fadeTotal)}</span>
              </td>
              <td className="num py-3 text-right text-paper-2">{t.deadlineTs > now ? `in ${countdown(t.deadlineTs - now)}` : shortTime(t.deadlineTs)}</td>
              <td className="num py-3 text-right">
                {t.resolution ? (
                  <span className={t.resolution.outcome === t.creatorSide ? "text-back" : "text-fade"}>
                    {t.resolution.outcome === "yes" ? "Yes" : "No"} at {valueText(t, t.resolution.observed)}
                  </span>
                ) : (
                  <span className="text-paper-3">n/a</span>
                )}
              </td>
              <td className="py-3 pl-4 text-right">
                <MarketActions take={t} now={now} mod={mod} moderate={moderate} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarketActions({ take, now, mod, moderate }: { take: Take; now: number; mod: Moderation; moderate: Moderate }) {
  const hidden = mod.hidden.find((h) => h.takeId === take.id);
  const cancel = mod.cancels.find((c) => c.takeId === take.id && c.status !== "failed");
  // Mirrors the server's rule: the registry only accepts Cancelled during the pre-market.
  const cancellable = take.phase === "challenge" && now < take.commitEndTs - 60 && !cancel;
  const btn = "rounded-[3px] border px-2 py-1 text-xs";
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {cancel?.status === "pending" && <span className="label text-gold">cancelling…</span>}
      {mod.featured.includes(take.id) ? (
        <button onClick={() => moderate(take.id, "unfeature")} className={`${btn} border-back/60 text-back`}>
          ★ Featured
        </button>
      ) : (
        <button onClick={() => moderate(take.id, "feature")} className={`${btn} border-rule text-paper-2 hover:border-paper-3`}>
          Feature
        </button>
      )}
      {cancellable && (
        <button onClick={() => moderate(take.id, "cancel")} className={`${btn} border-fade/60 text-fade hover:bg-fade/10`}>
          Cancel
        </button>
      )}
      {hidden ? (
        <button onClick={() => moderate(take.id, "unhide")} title={`Hidden by ${hidden.by}: ${hidden.reason}`} className={`${btn} border-gold/60 text-gold`}>
          Unhide
        </button>
      ) : (
        <button onClick={() => moderate(take.id, "hide")} className={`${btn} border-rule text-paper-2 hover:border-paper-3`}>
          Hide
        </button>
      )}
    </div>
  );
}

function DecidedTable({ rows }: { rows: Submission[] }) {
  if (!rows.length) return <p className="text-sm text-paper-2">Nothing decided yet.</p>;
  return (
    <ul className="divide-y divide-rule">
      {rows.map((s) => (
        <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
          <div className="min-w-0">
            <p>
              {submissionQuestion(s)} · @{s.handle} says {s.side === "yes" ? "Yes" : "No"}
            </p>
            <p className="mt-0.5 text-xs text-paper-3">
              {s.reviewedBy ? `${s.reviewedBy === "token" ? "review token" : s.reviewedBy}` : "reviewer not recorded"}
              {s.reviewedAt ? `, ${fullTime(s.reviewedAt)}` : ""}
              {s.edits?.length ? ` · changed: ${s.edits.join(", ")}` : ""}
            </p>
            {s.status === "rejected" && <p className="mt-1 text-xs text-fade">Rejected: {s.reason}</p>}
          </div>
          {s.status === "listed" ? (
            <Link href={marketPath(s.takeId!)} className="label text-back underline underline-offset-2">
              Market #{s.takeId}
            </Link>
          ) : s.status === "approved" ? (
            <span className="label text-gold">Opening…</span>
          ) : (
            <span className="label text-fade">Rejected</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Tile({ k, v, hint, tone }: { k: string; v: string; hint?: string; tone?: "gold" | "fade" }) {
  return (
    <div className="bg-ink-2 px-4 py-4">
      <dt className="label">{k}</dt>
      <dd className={`num mt-2 text-xl ${tone === "gold" ? "text-gold" : tone === "fade" ? "text-fade" : "text-paper"}`}>{v}</dd>
      {hint && <p className="mt-1 text-[11px] leading-snug text-paper-3">{hint}</p>}
    </div>
  );
}

function Badge({ tone, children }: { tone?: "back" | "gold"; children: React.ReactNode }) {
  const c = tone === "back" ? "border-back/50 bg-back/10 text-back" : tone === "gold" ? "border-gold/50 text-gold" : "border-rule text-paper-3";
  return <span className={`num rounded-[3px] border px-1.5 py-0.5 text-[11px] uppercase tracking-wider ${c}`}>{children}</span>;
}

function Check({ ok, children }: { ok: boolean | null; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-paper-2">
      <span className={`num w-3 shrink-0 ${ok === null ? "text-paper-3" : ok ? "text-back" : "text-fade"}`}>{ok === null ? "?" : ok ? "✓" : "✕"}</span>
      <span>{children}</span>
    </li>
  );
}

const FEEDBACK_KIND: Record<FeedbackRow["kind"], string> = { bug: "Bug", idea: "Idea", market: "Market request", other: "Other" };

function FeedbackList({ rows, mark, now }: { rows: FeedbackRow[] | null; mark: (id: string, done: boolean) => Promise<void>; now: number }) {
  if (!rows) return <p className="label">Loading…</p>;
  if (!rows.length) return <p className="text-sm text-paper-2">No feedback yet. The footer links to /feedback on every page.</p>;
  return (
    <ul className="divide-y divide-rule">
      {rows.map((f) => (
        <li key={f.id} className={`py-4 ${f.done ? "opacity-50" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Badge tone={f.kind === "bug" ? undefined : f.kind === "market" ? "back" : "gold"}>{FEEDBACK_KIND[f.kind]}</Badge>
              <span className="num text-xs text-paper-3">
                {f.xHandle ? `@${f.xHandle} (verified)` : "anonymous"}
                {f.contact && ` · ${f.contact}`} · {ago(f.at, now)}
                {f.page && ` · from ${f.page}`}
              </span>
            </span>
            <button onClick={() => mark(f.id, !f.done)} className="rounded-[3px] border border-rule px-2 py-1 text-xs text-paper-2 hover:border-paper-3">
              {f.done ? "Reopen" : "Mark handled"}
            </button>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{f.message}</p>
        </li>
      ))}
    </ul>
  );
}
