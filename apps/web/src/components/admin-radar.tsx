"use client";
import { useCallback, useEffect, useState } from "react";
import { adminHeaders } from "@/lib/use-admin";
import { ago, utc } from "@/lib/format";
import { useXLogin } from "@/lib/x-login";

interface RadarCall {
  postId: string;
  handle: string;
  url: string;
  text: string;
  posted: number;
  likes: number;
  asset: string;
  target: string;
  priceThen: number | null;
  kind: string;
  horizon: string | null;
  deadlineTs: number | null;
}

const KIND_LABEL: Record<string, string> = { "hit-high": "hits", "hit-low": "drops to", above: "above", below: "below" };

/** The create form, filled in from a radar call; the reviewer picks the pool and checks the rest. */
function createHref(c: RadarCall) {
  // The form has one Above / below type: "below" is its No side.
  const below = c.kind === "below";
  const q = new URLSearchParams({ post: c.url, asset: c.asset, kind: below ? "above" : c.kind, above: c.target, side: below ? "no" : "yes" });
  if (c.deadlineTs) q.set("deadline", String(c.deadlineTs));
  return `/create?${q}`;
}

/**
 * Admin: price calls the radar found in watched creators' posts, to list in a couple of clicks, and
 * the list of creators it watches.
 */
export function AdminRadar({ now }: { now: number }) {
  const x = useXLogin();
  const [data, setData] = useState<{ creators: { handle: string; checked: number | null }[]; calls: RadarCall[] } | null>(null);
  const [handle, setHandle] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/review/radar", { headers: await adminHeaders(x), cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, [x]);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/review/radar", {
      method: "POST",
      headers: { "content-type": "application/json", ...(await adminHeaders(x)) },
      body: JSON.stringify(body),
      keepalive: true,
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) setNote(out.error ?? `HTTP ${res.status}`);
    await load();
    return out;
  };

  if (!data) return <p className="label">Loading…</p>;
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_260px]">
      <section>
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-sm text-paper-2">
            Price calls found in watched creators&apos; posts from the last 3 days. Read the post, then list it or dismiss it.
          </p>
          <button
            onClick={async () => setNote(`Checked one more creator: ${(await post({ action: "scan" })).found ?? 0} new`)}
            className="shrink-0 text-xs text-paper-2 underline underline-offset-2 hover:text-paper"
          >
            Scan now
          </button>
        </div>
        {note && <p className="mt-2 text-xs text-paper-3">{note}</p>}
        {data.calls.length === 0 ? (
          <p className="mt-6 text-sm text-paper-2">Nothing new. The radar reads one creator every 2 minutes; add more creators to find more calls.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {data.calls.map((c) => {
              const move = c.priceThen ? Number(c.target) / c.priceThen - 1 : null;
              return (
                <li key={c.postId} className="card p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <a href={c.url} target="_blank" rel="noreferrer" className="text-paper hover:underline">
                      @{c.handle} · {ago(c.posted, now)} · {c.likes.toLocaleString()} likes ↗
                    </a>
                    <span className="num text-paper-2">
                      {c.asset} {KIND_LABEL[c.kind] ?? c.kind} {Number(c.target).toLocaleString("en-US")}
                      {move !== null && <span className="text-paper-3"> ({move >= 0 ? "+" : ""}{(move * 100).toFixed(1)}% from then)</span>}
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-paper-2">{c.text}</p>
                  <p className="mt-2 text-xs text-paper-3">
                    {c.deadlineTs ? `Time frame "${c.horizon}": deadline ${utc(c.deadlineTs)}` : "No time frame in the post: pick a deadline that fits it."}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <a
                      href={createHref(c)}
                      onClick={async (e) => {
                        // Marked used before leaving: a request started on the way out is cancelled with the page.
                        if (e.metaKey || e.ctrlKey || e.shiftKey) return void post({ action: "used", postId: c.postId });
                        e.preventDefault();
                        await post({ action: "used", postId: c.postId }).catch(() => {});
                        window.location.assign(createHref(c));
                      }}
                      className="rounded-[3px] bg-paper px-3 py-1.5 text-xs font-semibold text-ink"
                    >
                      Make it a market
                    </a>
                    <button onClick={() => post({ action: "dismiss", postId: c.postId })} className="rounded-[3px] border border-rule px-3 py-1.5 text-xs text-paper-2 hover:border-paper-3">
                      Dismiss
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <aside>
        <p className="label">Watching {data.creators.length}</p>
        <form
          className="mt-3 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!handle.trim()) return;
            await post({ action: "watch", handle });
            setHandle("");
          }}
        >
          <input
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="@handle"
            className="w-full rounded-[3px] border border-rule bg-ink-2 px-2.5 py-1.5 text-xs outline-none focus:border-paper-3"
          />
          <button className="rounded-[3px] border border-rule px-2.5 text-xs text-paper-2 hover:border-paper-3">Add</button>
        </form>
        <ul className="mt-3 space-y-1.5 text-xs">
          {data.creators.map((c) => (
            <li key={c.handle} className="flex items-center justify-between gap-2 text-paper-2">
              <span>@{c.handle}</span>
              <span className="flex items-center gap-2 text-paper-3">
                {c.checked ? ago(c.checked, now) : "not yet"}
                <button onClick={() => post({ action: "unwatch", handle: c.handle })} className="hover:text-fade" aria-label={`Stop watching @${c.handle}`}>
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
