"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { callText, fetchCreatorCalls, moveText, type CallSummary, type LoggedCall } from "@/lib/calls";
import { dayLabel, usdNum } from "@/lib/format";
import { Info } from "./info";
import { ShareLink } from "./share-link";

/**
 * A creator's scorecard from calls people logged off their X posts: how often they are right when
 * they name a price, their boldest hit and miss, and every call with its result.
 */
export function CreatorCalls({ handle }: { handle: string }) {
  const [data, setData] = useState<{ calls: LoggedCall[]; summary: CallSummary; pending: number; minScored: number } | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchCreatorCalls(handle)
      .then((d) => live && setData(d))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, [handle]);

  const s = data?.summary;
  const best = data?.calls.find((c) => c.id === s?.best);
  const worst = data?.calls.find((c) => c.id === s?.worst);
  const rate = s?.hitRate != null ? `${Math.round(s.hitRate * 100)}%` : null;

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="label flex items-center gap-1.5">
          Called on X
          <Info>
            Price calls from @{handle}&apos;s posts, logged by people and checked by an admin. Each is scored against CoinGecko: a &quot;hits&quot; call
            counts the moment the price gets there, a &quot;closes above&quot; call is read at the deadline. Calls marked as jokes are listed but not
            counted.
          </Info>
        </h2>
        <span className="flex gap-4 text-xs">
          {rate && <ShareLink text={`@${handle} hits ${rate} of their price calls. See the record:`} path={`/creator/${handle}`} label="Share scorecard" />}
          <Link href="/log" className="text-paper-2 underline underline-offset-2 hover:text-paper">
            Log a call
          </Link>
        </span>
      </div>

      {data === undefined ? (
        <p className="mt-3 text-sm text-paper-3">Loading…</p>
      ) : !data || data.calls.length === 0 ? (
        <p className="mt-3 text-sm text-paper-2">
          No calls logged for @{handle} yet{data?.pending ? ` (${data.pending} waiting for review)` : ""}. Seen them call a price?{" "}
          <Link href="/log" className="text-paper underline decoration-rule underline-offset-4">
            Log it
          </Link>
          .
        </p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-1 gap-px overflow-hidden rounded-[8px] border border-rule bg-rule md:grid-cols-3">
            <div className="bg-ink-2 px-5 py-5">
              <p className="label">Hit rate</p>
              <p className={`num mt-2 text-5xl ${rate ? (s!.hitRate! >= 0.5 ? "text-up" : "text-down") : "text-paper-3"}`}>{rate ?? "n/a"}</p>
              <p className="mt-2 text-[11px] leading-snug text-paper-3">
                {s!.scored ? `${s!.hits} of ${s!.scored} scored calls came true` : "nothing scored yet"}
                {!rate && s!.scored < data.minScored ? `; shown from ${data.minScored} scored calls` : ""}
                {s!.open ? ` · ${s!.open} still open` : ""}
                {data.pending ? ` · ${data.pending} waiting for review` : ""}
              </p>
            </div>
            <Standout title="Boldest hit" c={best} tone="up" />
            <Standout title="Biggest miss" c={worst} tone="down" />
          </div>

          <ul className="mt-4 divide-y divide-rule rounded-[8px] border border-rule">
            {data.calls.map((c) => (
              <li key={c.id}>
                <a href={c.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-4 py-3 hover:bg-ink-2">
                  <span className="num w-14 shrink-0 text-[11px] text-paper-3">{dayLabel(c.postedAt)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="num block text-sm text-paper">
                      {callText(c)}
                      {moveText(c) && <span className="text-paper-3"> ({moveText(c)})</span>}
                    </span>
                    <span className="block truncate text-xs text-paper-3">
                      by {dayLabel(c.deadlineTs)} · {c.text}
                    </span>
                  </span>
                  <Result c={c} />
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Standout({ title, c, tone }: { title: string; c: LoggedCall | undefined; tone: "up" | "down" }) {
  return (
    <div className="bg-ink-2 px-5 py-5">
      <p className="label">{title}</p>
      {c ? (
        <a href={c.url} target="_blank" rel="noreferrer" className="group mt-2 block">
          <p className={`num text-lg ${tone === "up" ? "text-up" : "text-down"}`}>
            {callText(c)} {moveText(c) && <span className="text-sm">({moveText(c)})</span>}
          </p>
          <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-paper-3 group-hover:text-paper-2">“{c.text}”</p>
        </a>
      ) : (
        <p className="mt-2 text-sm text-paper-3">None yet</p>
      )}
    </div>
  );
}

function Result({ c }: { c: LoggedCall }) {
  if (c.tone === "joke") return <span className="label shrink-0 text-paper-3" title="Marked as a joke: not counted">joke</span>;
  if (!c.result) return <span className="label shrink-0 text-paper-3">open</span>;
  return (
    <span
      className={`label shrink-0 rounded-[3px] border px-2 py-0.5 ${c.result === "hit" ? "border-up text-up" : "border-down text-down"}`}
      title={c.priceEnd ? `Price that settled it: ${usdNum(c.priceEnd)}` : undefined}
    >
      {c.result === "hit" ? "hit" : "miss"}
    </span>
  );
}
