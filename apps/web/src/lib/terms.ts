"use client";
import { useCallback, useEffect, useState } from "react";

/** Bump when the Terms change in a way people should agree to again. */
export const TERMS_VERSION = "2026-12-07";
const KEY = "vouchbook:terms";
const EVENT = "vouchbook:terms";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === TERMS_VERSION;
  } catch {
    return false;
  }
}

/**
 * Whether this browser agreed to the current Terms, and a way to record it. Per browser only: it
 * gates the first trade, it is not a signed record. Unreadable storage means "not agreed yet", so
 * the checkbox shows again rather than being skipped.
 */
export function useTerms(): { accepted: boolean; accept: () => void } {
  const [accepted, setAccepted] = useState(false);
  useEffect(() => {
    setAccepted(read());
    const sync = () => setAccepted(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const accept = useCallback(() => {
    try {
      localStorage.setItem(KEY, TERMS_VERSION);
    } catch {
      // Agreeing still lets this trade through; the checkbox just shows again next time.
    }
    setAccepted(true);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { accepted, accept };
}
