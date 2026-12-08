"use client";
import { useEffect, useState } from "react";

export interface PublicModeration {
  hidden: { takeId: number; reason: string }[];
  cancelling: number[];
  featured: number[];
}

let cached: { at: number; value: Promise<PublicModeration> } | null = null;
const EMPTY: PublicModeration = { hidden: [], cancelling: [], featured: [] };

function load(): Promise<PublicModeration> {
  if (!cached || Date.now() - cached.at > 30_000) {
    cached = {
      at: Date.now(),
      value: fetch("/api/moderation")
        .then((r) => (r.ok ? (r.json() as Promise<PublicModeration>) : EMPTY))
        .catch(() => EMPTY),
    };
  }
  return cached.value;
}

/**
 * Markets an admin hid from listings or is cancelling. Shared by every component, refreshed every 30s.
 * `ready` is false until the first read lands, for a view that must not show a hidden market even briefly.
 */
export function useModeration(): PublicModeration & { ready: boolean } {
  const [m, setM] = useState<PublicModeration & { ready: boolean }>({ ...EMPTY, ready: false });
  useEffect(() => {
    let live = true;
    const run = () => load().then((v) => live && setM({ ...v, ready: true }));
    run();
    const t = setInterval(run, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return m;
}

/** Drop a cached read, so an admin sees their own change straight away. */
export const refreshModeration = () => {
  cached = null;
};
