"use client";
import { useCallback, useEffect, useState } from "react";

// The two lists a wallet keeps of other traders: follows put their bets in the bell, bookmarks
// only save them for later. Same shape on the API: GET ?<owner key>=, POST { <owner key>, wallet, on }.
const LISTS = {
  follows: { path: "/api/follows", owner: "follower", field: "following" },
  bookmarks: { path: "/api/bookmarks", owner: "owner", field: "saved" },
} as const;

function useTraderList(list: keyof typeof LISTS, me: string | null) {
  const { path, owner, field } = LISTS[list];
  const [wallets, setWallets] = useState<string[] | null>(null);
  useEffect(() => {
    setWallets(me ? null : []);
    if (!me) return;
    let stale = false;
    fetch(`${path}?${owner}=${me}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((b: Record<string, string[]>) => !stale && setWallets(b[field] ?? []))
      .catch(() => !stale && setWallets([]));
    return () => {
      stale = true;
    };
  }, [me, path, owner, field]);

  const set = useCallback(
    async (wallet: string, on: boolean) => {
      if (!me) throw new Error("connect a wallet first");
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ [owner]: me, wallet, on }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `could not save (HTTP ${res.status})`);
      setWallets((all) => (on ? [wallet, ...(all ?? []).filter((w) => w !== wallet)] : (all ?? []).filter((w) => w !== wallet)));
    },
    [me, path, owner],
  );
  return { wallets, set };
}

/** The traders `me` follows, and a way to follow or unfollow one. Their bets show in me's bell. */
export function useFollows(me: string | null) {
  const { wallets, set } = useTraderList("follows", me);
  return { following: new Set(wallets ?? []), list: wallets, follow: set };
}

/** The traders `me` saved, newest first. Saving is quiet: no notifications. */
export function useBookmarks(me: string | null) {
  const { wallets, set } = useTraderList("bookmarks", me);
  return { saved: new Set(wallets ?? []), list: wallets, save: set };
}
