"use client";
import { useCallback, useEffect, useState } from "react";

/** The traders `me` follows, and a way to follow or unfollow one. Their bets show in me's bell. */
export function useFollows(me: string | null) {
  const [following, setFollowing] = useState<Set<string>>(new Set());
  useEffect(() => {
    setFollowing(new Set());
    if (!me) return;
    let stale = false;
    fetch(`/api/follows?follower=${me}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { following: [] }))
      .then((b: { following: string[] }) => !stale && setFollowing(new Set(b.following)))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [me]);

  const follow = useCallback(
    async (wallet: string, on: boolean) => {
      if (!me) throw new Error("connect a wallet first");
      const res = await fetch("/api/follows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ follower: me, wallet, on }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `follow failed (${res.status})`);
      setFollowing((s) => {
        const next = new Set(s);
        if (on) next.add(wallet);
        else next.delete(wallet);
        return next;
      });
    },
    [me],
  );
  return { following, follow };
}
