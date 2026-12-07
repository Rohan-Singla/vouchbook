"use client";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { onWalletError, useWallet } from "@/lib/wallet";
import { SPRING } from "./motion";

const Ctx = createContext<() => void>(() => {});

/** Opens the Connect wallet dialog from anywhere: header, trade slip, portfolio. */
export const useConnectWallet = () => useContext(Ctx);

const INSTALL = [
  { name: "Phantom", url: "https://phantom.com/download" },
  { name: "Solflare", url: "https://solflare.com/download" },
  { name: "Backpack", url: "https://backpack.app/downloads" },
];

/**
 * The one way in: a browser wallet if the visitor has one, otherwise a wallet created for them
 * when they sign in with X (Privy holds that key, never this site or the browser).
 */
export function ConnectWalletProvider({ children }: { children: ReactNode }) {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const show = useCallback(() => {
    setError(null);
    setOpen(true);
  }, []);

  // A rejected or failed connection only reports through the adapter's error callback, which also
  // carries signing and sending errors; only errors after a wallet was picked here are shown.
  const picked = useRef(false);
  useEffect(
    () =>
      onWalletError((e) => {
        if (!picked.current) return;
        picked.current = false;
        setError(e.message || "The wallet did not connect. Try again.");
      }),
    [],
  );

  // Close once a wallet is connected, whichever route got there.
  useEffect(() => {
    if (w.kind) picked.current = false;
    if (open && w.kind) setOpen(false);
  }, [open, w.kind]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  return (
    <Ctx.Provider value={show}>
      {children}
      <AnimatePresence>
      {open && (
        <motion.div
          key="connect"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
          onMouseDown={() => setOpen(false)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.2 } }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: SPRING.popup }}
            exit={{ opacity: 0, scale: 0.97, y: 4, transition: { duration: 0.15 } }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="connect-title"
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[12px] border border-rule bg-ink-2 p-5 shadow-[0_24px_48px_rgba(0,0,0,0.35)]"
          >
            <div className="flex items-center justify-between">
              <h2 id="connect-title" className="text-base font-semibold text-paper">Connect wallet</h2>
              <button onClick={() => setOpen(false)} aria-label="Close" className="text-paper-3 hover:text-paper">✕</button>
            </div>
            <p className="mt-1 text-xs text-paper-3">Devnet only. Set your wallet to devnet; test funds are free.</p>

            <div className="mt-4 space-y-2">
              {w.available.map((x) => (
                <button
                  key={x.name}
                  onClick={() => {
                    setError(null);
                    picked.current = true;
                    w.connect(x.name).catch((e: Error) => setError(e.message));
                  }}
                  className="flex w-full items-center gap-3 rounded-[8px] border border-rule px-3 py-2.5 text-sm text-paper hover:border-paper-3"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={x.icon} alt="" width={22} height={22} className="rounded-[4px]" />
                  {x.name}
                  <span className="ml-auto text-xs text-paper-3">Detected</span>
                </button>
              ))}
              {INSTALL.filter((i) => !w.available.some((a) => a.name === i.name)).map((i) => (
                <a
                  key={i.name}
                  href={i.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center gap-3 rounded-[8px] border border-dashed border-rule px-3 py-2.5 text-sm text-paper-2 hover:border-paper-3"
                >
                  {i.name}
                  <span className="ml-auto text-xs text-paper-3">Install ↗</span>
                </a>
              ))}
            </div>

            {w.canLogin && (
              <>
                <div className="my-4 flex items-center gap-3 text-[11px] text-paper-3">
                  <span className="h-px flex-1 bg-rule" />
                  no wallet?
                  <span className="h-px flex-1 bg-rule" />
                </div>
                <button
                  onClick={() => {
                    setOpen(false);
                    w.login();
                  }}
                  className="w-full rounded-[8px] bg-paper py-2.5 text-sm font-semibold text-ink"
                >
                  Create a wallet with X
                </button>
                <p className="mt-2 text-[11px] leading-relaxed text-paper-3">
                  Sign in with X and we set up a devnet wallet with test mUSDC. Its key is held by Privy, not by this site or your browser.
                </p>
              </>
            )}
            {error && <p className="num mt-3 text-xs text-fade">{error}</p>}
            <p className="mt-4 border-t border-rule pt-3 text-[11px] leading-relaxed text-paper-3">
              By connecting you agree to the{" "}
              <Link href="/terms" onClick={() => setOpen(false)} className="text-paper-2 underline underline-offset-2">
                Terms of Use and Privacy
              </Link>
              . Beta on devnet: test money only, never real funds. We will never ask for your seed phrase.
            </p>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </Ctx.Provider>
  );
}
