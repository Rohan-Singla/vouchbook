"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { fullTime, shortAddr, usdNum } from "@/lib/format";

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
  pool: string;
  poolName: string;
  liquidityUsd: number;
  above: string;
  side: "yes" | "no";
  deadlineTs: number;
  challengeSecs: number;
  windowSecs: number;
  snapshot: { text: string; likes: number; replies: number; createdAt: string; author: { name: string; avatar: string | null; verified: boolean } };
  reason?: string;
  takeId?: number;
  error?: string;
}

const KEY = "vouchbook-review-token";

/** The review queue. The token stays in this browser and goes only to our own /api/review. */
export function ReviewQueue() {
  const [token, setToken] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [rows, setRows] = useState<Submission[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"pending" | "done">("pending");

  useEffect(() => {
    try {
      setToken(localStorage.getItem(KEY));
    } catch {
      setToken(null);
    }
  }, []);

  const load = async (t = token) => {
    if (!t) return;
    const res = await fetch("/api/review", { headers: { authorization: `Bearer ${t}` } });
    const body = await res.json();
    if (res.ok) {
      setRows(body.submissions);
      setError(null);
    } else {
      setError(body.error);
      if (res.status === 401) {
        setToken(null);
        try {
          localStorage.removeItem(KEY);
        } catch {}
      }
    }
  };
  useEffect(() => {
    load();
    const t = setInterval(() => load(), 15_000);
    return () => clearInterval(t);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (id: string, action: "approve" | "reject", reason?: string) => {
    const res = await fetch("/api/review", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ id, action, reason }),
    });
    const body = await res.json();
    if (!res.ok) setError(body.error);
    load();
  };

  if (!token) {
    return (
      <form
        className="card max-w-md p-5"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            localStorage.setItem(KEY, draft.trim());
          } catch {}
          setToken(draft.trim());
          load(draft.trim());
        }}
      >
        <p className="text-sm text-paper-2">Reviewers only. Enter the review token.</p>
        <input
          type="password"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="num mt-3 w-full rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
        />
        <button className="mt-3 rounded-[4px] bg-paper px-4 py-2 text-sm font-semibold text-ink">Open queue</button>
        {error && <p className="mt-2 text-sm text-fade">{error}</p>}
      </form>
    );
  }

  const shown = (rows ?? []).filter((r) => (tab === "pending" ? r.status === "pending" || r.status === "failed" : r.status !== "pending" && r.status !== "failed"));
  return (
    <div>
      <div className="flex gap-2">
        {(["pending", "done"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full border px-3 py-1.5 text-xs ${tab === t ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`}
          >
            {t === "pending" ? "To review" : "Decided"}{" "}
            <span className="num opacity-60">
              {rows ? rows.filter((r) => (t === "pending" ? r.status === "pending" || r.status === "failed" : r.status !== "pending" && r.status !== "failed")).length : ""}
            </span>
          </button>
        ))}
      </div>
      {error && <p className="mt-4 text-sm text-fade">{error}</p>}
      {!rows ? (
        <p className="label mt-6">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="mt-6 text-sm text-paper-2">{tab === "pending" ? "Queue is empty." : "Nothing decided yet."}</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {shown.map((s) => (
            <Card key={s.id} s={s} onAct={act} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Card({ s, onAct }: { s: Submission; onAct: (id: string, a: "approve" | "reject", reason?: string) => void }) {
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const commitEnd = Math.floor(Date.now() / 1000) + s.challengeSecs;
  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-medium">
            {s.asset} {s.side === "yes" ? "above" : "at or below"} ${s.above} at {fullTime(s.deadlineTs)}
          </p>
          <p className="mt-1 text-sm text-paper-2">
            @{s.handle} says {s.side === "yes" ? "yes" : "no"} · {s.poolName} · liquidity {usdNum(s.liquidityUsd)}
          </p>
          <p className="mt-2">
            {s.byCreator ? (
              <span className="num rounded-[3px] border border-back/50 bg-back/10 px-1.5 py-0.5 text-[11px] uppercase tracking-wider text-back">
                ✓ Submitted by the creator, verified with X
              </span>
            ) : s.submittedBy ? (
              <span className="num rounded-[3px] border border-gold/50 px-1.5 py-0.5 text-[11px] uppercase tracking-wider text-gold">
                Community: logged in as @{s.submittedBy}
              </span>
            ) : (
              <span className="num rounded-[3px] border border-rule px-1.5 py-0.5 text-[11px] uppercase tracking-wider text-paper-3">
                Community: not logged in
              </span>
            )}
          </p>
        </div>
        <span className="num text-xs text-paper-3">
          #{s.id} · {s.submitter ? `from ${shortAddr(s.submitter)}` : "anonymous"} · {fullTime(s.createdAt)}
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
            <a href={s.post} target="_blank" rel="noreferrer" className="underline underline-offset-2">open on X ↗</a>
          </p>
        </div>
        <div className="text-sm">
          <p className="label">Shown on the market</p>
          <p className="mt-1 font-serif text-lg italic leading-snug">“{s.quote}”</p>
          <p className="label mt-4">Check before approving</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-paper-2">
            <li>The post really calls {s.asset} {s.side === "yes" ? "above" : "below"} ${s.above} by about this time.</li>
            <li>The quote is the creator&apos;s words, not a paraphrase that changes the call.</li>
            <li>
              The pre-market would end around {fullTime(commitEnd)} if approved now, well before the deadline.
            </li>
          </ul>
        </div>
      </div>

      {s.status === "failed" && <p className="mt-3 text-sm text-fade">Opening failed: {s.error}. Approve again to retry, or reject.</p>}
      {s.status === "rejected" && <p className="mt-3 text-sm text-fade">Rejected: {s.reason}</p>}
      {s.status === "listed" && (
        <Link href={`/take/${s.takeId}`} className="mt-3 inline-block text-sm text-back underline underline-offset-2">Live as market #{s.takeId}</Link>
      )}
      {s.status === "approved" && <p className="mt-3 text-sm text-paper-2">Approved. The keeper opens it within a minute.</p>}

      {(s.status === "pending" || s.status === "failed") && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button onClick={() => onAct(s.id, "approve")} className="rounded-[4px] bg-back px-4 py-2 text-sm font-semibold text-on-accent">
            Approve and list
          </button>
          {rejecting ? (
            <>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason the submitter will see"
                className="min-w-0 flex-1 rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
              />
              <button
                disabled={!reason.trim()}
                onClick={() => onAct(s.id, "reject", reason)}
                className="rounded-[4px] border border-fade/60 px-4 py-2 text-sm text-fade disabled:opacity-40"
              >
                Reject
              </button>
            </>
          ) : (
            <button onClick={() => setRejecting(true)} className="rounded-[4px] border border-rule px-4 py-2 text-sm text-paper-2 hover:border-paper-3">
              Reject…
            </button>
          )}
        </div>
      )}
    </li>
  );
}
