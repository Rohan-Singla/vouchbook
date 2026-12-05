"use client";
import { useEffect, useState } from "react";
import type { Major } from "@/app/api/majors/route";

let cache: Promise<Major[]> | null = null;
let at = 0;

/** BTC, ETH and SOL prices from /api/majors, shared by every component on the page, refreshed each minute. */
export function useMajors(): Major[] | null {
  const [majors, setMajors] = useState<Major[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (!cache || Date.now() - at > 60_000) {
        at = Date.now();
        cache = fetch("/api/majors")
          .then((r) => (r.ok ? r.json() : { majors: [] }))
          .then((b) => b.majors as Major[])
          .catch(() => []);
      }
      cache.then((m) => live && setMajors(m));
    };
    load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return majors;
}
