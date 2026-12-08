"use client";
import { useCallback, useEffect, useState } from "react";

export type PushState = "unsupported" | "denied" | "off" | "on";

const urlB64ToBytes = (s: string) => {
  const b = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? navigator.serviceWorker.register("/sw.js");
}

/** This browser's push subscription, if it has one. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  return (await (await registration()).pushManager.getSubscription()) ?? null;
}

/**
 * Browser notifications for the active wallet: its markets resolving, someone betting against it,
 * and bets by traders this browser follows. `enable` asks for permission, subscribes and tells the
 * API which wallet to watch; calling it again with another wallet moves the subscription over.
 */
export function usePush(wallet: string | null) {
  const [state, setState] = useState<PushState>("off");
  const [following, setFollowing] = useState<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    if (!supported()) return setState("unsupported");
    if (Notification.permission === "denied") return setState("denied");
    const sub = await currentSubscription();
    setState(sub ? "on" : "off");
    if (sub) {
      const res = await fetch(`/api/push?endpoint=${encodeURIComponent(sub.endpoint)}`, { cache: "no-store" }).catch(() => null);
      if (res?.ok) setFollowing(new Set(((await res.json()) as { following: string[] }).following));
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const enable = useCallback(async () => {
    if (!supported()) throw new Error("This browser cannot show notifications. On iPhone, add Vouchbook to your home screen first.");
    if ((await Notification.requestPermission()) !== "granted") {
      await refresh();
      throw new Error("Notifications are blocked for this site in your browser settings.");
    }
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = (await (await fetch("/api/push", { cache: "no-store" })).json()) as { publicKey: string | null };
      if (!publicKey) throw new Error("Notifications are not set up on the server yet.");
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(publicKey) });
    }
    const res = await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), wallet }),
    });
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "could not turn notifications on");
    await refresh();
    return sub;
  }, [wallet, refresh]);

  const disable = useCallback(async () => {
    const sub = await currentSubscription();
    if (sub) {
      await fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setFollowing(new Set());
    await refresh();
  }, [refresh]);

  /** Follow or unfollow a trader; following turns notifications on first if needed. */
  const follow = useCallback(
    async (trader: string, on: boolean) => {
      const sub = (await currentSubscription()) ?? (on ? await enable() : null);
      if (!sub) return;
      const res = await fetch("/api/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint, follow: trader, on }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "could not save");
      await refresh();
    },
    [enable, refresh],
  );

  return { state, following, enable, disable, follow };
}
