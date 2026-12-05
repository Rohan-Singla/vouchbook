"use client";
import { useState } from "react";
import { useXLogin } from "@/lib/x-login";

const KINDS = [
  ["bug", "Something broke"],
  ["idea", "An idea"],
  ["market", "A market I want"],
  ["other", "Something else"],
] as const;

export function FeedbackForm({ from }: { from: string }) {
  const x = useXLogin();
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("idea");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [state, setState] = useState<{ sending: boolean; done: boolean; error: string | null }>({ sending: false, done: false, error: null });

  if (state.done)
    return (
      <div className="card max-w-xl p-6">
        <p className="font-serif text-2xl italic">Got it, thank you.</p>
        <p className="mt-2 text-sm text-paper-2">Every message is read. If you left a way to reach you, expect a reply.</p>
        <button onClick={() => (setMessage(""), setState({ sending: false, done: false, error: null }))} className="mt-4 text-sm underline underline-offset-2">
          Send another
        </button>
      </div>
    );

  return (
    <form
      className="card max-w-xl p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setState({ sending: true, done: false, error: null });
        const res = await fetch("/api/feedback", {
          method: "POST",
          headers: { "content-type": "application/json", ...(x.idToken ? { "privy-id-token": x.idToken } : {}) },
          body: JSON.stringify({ kind, message, contact, page: from }),
        }).catch(() => null);
        const body = res ? await res.json().catch(() => ({})) : { error: "could not reach the server" };
        setState({ sending: false, done: !!res?.ok, error: res?.ok ? null : (body.error ?? "something went wrong") });
      }}
    >
      <fieldset>
        <legend className="label">What is it about</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {KINDS.map(([k, label]) => (
            <button
              type="button"
              key={k}
              onClick={() => setKind(k)}
              aria-pressed={kind === k}
              className={`rounded-full border px-3 py-1.5 text-xs ${kind === k ? "border-paper bg-paper text-ink" : "border-rule text-paper-2 hover:border-paper-3"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="mt-5 block">
        <span className="label">Message</span>
        <textarea
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={6}
          maxLength={2000}
          placeholder={kind === "market" ? "Which creator, which call, which post?" : "What happened, or what would make this better?"}
          className="mt-2 w-full rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
        />
      </label>
      <label className="mt-4 block">
        <span className="label">How to reach you (optional)</span>
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder={x.handle ? `@${x.handle}` : "email or @handle"}
          className="mt-2 w-full rounded-[4px] border border-rule bg-ink px-3 py-2 text-sm outline-none focus:border-paper-3"
        />
      </label>
      {x.handle && <p className="mt-2 text-xs text-paper-3">Sent as @{x.handle}, verified with X.</p>}
      <button disabled={state.sending || message.trim().length < 5} className="mt-5 rounded-[4px] bg-back px-4 py-2 text-sm font-semibold text-on-accent disabled:opacity-40">
        {state.sending ? "Sending…" : "Send feedback"}
      </button>
      {state.error && <p className="mt-2 text-sm text-fade">{state.error}</p>}
    </form>
  );
}
