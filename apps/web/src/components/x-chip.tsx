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
        className="hidden rounded-[3px] border border-rule px-2.5 py-1.5 text-xs text-paper-2 hover:border-paper-3 hover:text-paper sm:block"
      >
        Connect X
      </button>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Signed in with X as @${x.handle}`}
        className="flex items-center gap-2 rounded-[3px] border border-rule py-1 pl-1 pr-1 text-xs text-paper-2 hover:border-paper-3 sm:pr-2.5"
      >
        {x.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={x.avatar} alt="" width={22} height={22} className="rounded-full" />
        ) : (
          <span className="grid size-[22px] place-items-center rounded-full bg-ink-3 font-mono text-[11px]">{x.handle.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="hidden sm:inline">@{x.handle}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-64 rounded-[4px] border border-rule bg-ink-2 p-4 text-sm shadow-[0_12px_32px_rgba(0,0,0,0.25)]">
          <p className="label">X account</p>
          <p className="mt-2 text-paper">@{x.handle}</p>
          <p className="mt-2 text-xs leading-relaxed text-paper-3">Used to comment, to list your own calls, and to show who you are on markets.</p>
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
