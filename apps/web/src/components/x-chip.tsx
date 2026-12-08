"use client";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "@/lib/wallet";
import { useXLogin } from "@/lib/x-login";

/**
 * Header X account: comments, listing a call and the admin dashboard all need it, so its state is
 * always visible. Signed in, the avatar and handle open a menu to sign out; signed out, a button.
 */
export function XChip() {
  const x = useXLogin();
  const w = useWallet();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!x.enabled || !x.ready) return null;

  if (!x.handle) {
    return (
      <button
        onClick={x.login}
        aria-label="Connect X"
        title="Connect X: comment, list calls and show your handle"
        className="hidden h-8 items-center gap-1.5 rounded-[3px] border border-rule px-2 text-xs text-paper-2 hover:border-paper-3 hover:text-paper sm:flex"
      >
        <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
        <span className="hidden xl:inline">Connect</span>
      </button>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Signed in with X as @${x.handle}`}
        className="flex items-center gap-2 rounded-[3px] border border-rule py-1 pl-1 pr-1 text-xs text-paper-2 hover:border-paper-3 xl:pr-2.5"
      >
        {x.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={x.avatar} alt="" width={22} height={22} className="rounded-full" />
        ) : (
          <span className="grid size-[22px] place-items-center rounded-full bg-ink-3 font-mono text-[11px]">{x.handle.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="hidden xl:inline">@{x.handle}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-64 rounded-[4px] border border-rule bg-ink-2 p-4 text-sm shadow-[0_12px_32px_rgba(0,0,0,0.25)]">
          <p className="label">X account</p>
          <p className="mt-2 text-paper">@{x.handle}</p>
          <p className="mt-2 text-xs leading-relaxed text-paper-3">Used to comment, to list calls, and to show who you are on markets.</p>
          <button
            onClick={() => {
              setOpen(false);
              x.logout();
            }}
            className="mt-4 w-full rounded-[3px] border border-rule py-2 text-xs text-paper-2 hover:border-paper-3"
          >
            Sign out of X
          </button>
          {w.kind === "embedded" && (
            <p className="mt-2 text-[11px] leading-relaxed text-paper-3">This also disconnects the built-in wallet. Its funds stay; sign in again to get it back.</p>
          )}
        </div>
      )}
    </div>
  );
}
