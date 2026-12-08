"use client";
import { useCallback, useEffect, useState } from "react";
import { KINDS, moveText, type CallKind } from "@/lib/calls";
import { adminHeaders } from "@/lib/use-admin";
import { ago, usdNum, utc } from "@/lib/format";
import { useXLogin } from "@/lib/x-login";

interface PendingCall {
  id: number;
  handle: string;
  url: string;
  text: string;
  postedAt: number;
  asset: string;
  kind: CallKind;
  target: number;
  deadlineTs: number;
  priceThen: number | null;
  loggedBy: string;
  status: "pending" | "approved" | "rejected";
  tone: "serious" | "joke";
  result: "hit" | "miss" | null;
}

/**
 * Admin: calls people logged from X posts. Read the post, fix the reading if it is off, and say
 * whether it was meant seriously; a joke stays on the creator's record but out of the hit rate.
 */
export function AdminCalls({ now }: { now: number }) {
  const x = useXLogin();
  const [calls, setCalls] = useState<PendingCall[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/review/calls", { headers: await adminHeaders(x), cache: "no-store" });
    if (res.ok) setCalls((await res.json()).calls);
  }, [x]);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const decide = async (body: Record<string, unknown>) => {
    setNote(null);
    const res = await fetch("/api/review/calls", {
      method: "POST",
      headers: { "content-type": "application/json", ...(await adminHeaders(x)) },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) setNote(out.error ?? `HTTP ${res.status}`);
    await load();
  };

  if (!calls) return <p className="label">Loading…</p>;
  const pending = calls.filter((c) => c.status === "pending");
  const recent = calls.filter((c) => c.status !== "pending");
  return (
    <div>
      <p className="text-sm text-paper-2">Price calls people logged from X. Approved ones go on the creator&apos;s scorecard and are scored at the deadline.</p>
      {note && <p className="mt-2 text-sm text-fade">{note}</p>}
      {pending.length === 0 ? (
        <p className="mt-6 text-sm text-paper-2">Nothing waiting.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {pending.map((c) => (
            <Pending key={c.id} c={c} now={now} decide={decide} />
          ))}
        </ul>
      )}
      {recent.length > 0 && (
        <>
          <p className="label mt-10">Decided in the last 3 days</p>
          <ul className="mt-3 divide-y divide-rule text-sm">
            {recent.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <a href={c.url} target="_blank" rel="noreferrer" className="text-paper-2 hover:text-paper">
                  @{c.handle} · {c.asset} {KINDS.find((k) => k.kind === c.kind)?.verb} {usdNum(c.target)}
                </a>
                <span className="label">
                  {c.status}
                  {c.status === "approved" && ` · ${c.tone}${c.result ? ` · ${c.result}` : ""}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Pending({ c, now, decide }: { c: PendingCall; now: number; decide: (b: Record<string, unknown>) => Promise<void> }) {
  const [kind, setKind] = useState(c.kind);
  const [target, setTarget] = useState(String(c.target));
  const [busy, setBusy] = useState(false);
  const run = async (b: Record<string, unknown>) => {
    setBusy(true);
    await decide({ id: c.id, ...b });
    setBusy(false);
  };
  const move = moveText({ target: Number(target), priceThen: c.priceThen });
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <a href={c.url} target="_blank" rel="noreferrer" className="text-paper hover:underline">
          @{c.handle} · posted {ago(c.postedAt, now)} ↗
        </a>
        <span className="text-paper-3">logged by {c.loggedBy.length > 20 ? `${c.loggedBy.slice(0, 4)}…${c.loggedBy.slice(-4)}` : `@${c.loggedBy}`}</span>
      </div>
      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-paper-2">{c.text}</p>
      <div className="num mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-paper">{c.asset}</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as CallKind)} className="rounded-[3px] border border-rule bg-ink-2 px-2 py-1 text-sm">
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.verb}
            </option>
          ))}
        </select>
        <input
          aria-label="Price"
          value={target}
          onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ""))}
          className="w-28 rounded-[3px] border border-rule bg-ink-2 px-2 py-1 text-sm"
        />
        <span className="text-paper-3">
          by {utc(c.deadlineTs)}
          {c.priceThen ? ` · was ${usdNum(c.priceThen)} (${move})` : " · no price at posting"}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={busy} onClick={() => run({ action: "approve", tone: "serious", kind, target: Number(target) })} className="rounded-[3px] bg-paper px-3 py-1.5 text-xs font-semibold text-ink disabled:opacity-40">
          Approve
        </button>
        <button disabled={busy} onClick={() => run({ action: "approve", tone: "joke", kind, target: Number(target) })} className="rounded-[3px] border border-rule px-3 py-1.5 text-xs text-paper-2 hover:border-paper-3 disabled:opacity-40">
          Approve as a joke
        </button>
        <button disabled={busy} onClick={() => run({ action: "reject" })} className="rounded-[3px] border border-rule px-3 py-1.5 text-xs text-paper-2 hover:border-fade hover:text-fade disabled:opacity-40">
          Reject
        </button>
      </div>
    </li>
  );
}
