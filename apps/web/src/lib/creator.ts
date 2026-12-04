"use client";
import { useEffect, useState } from "react";
import type { Take } from "./takes";

/** Mirrors XProfile in lib/x.ts (server-only). */
export interface Profile {
  handle: string;
  name: string;
  avatar: string | null;
  verified: boolean;
  bio: string;
  followers: number;
  following: number;
  posts: number;
  joined: string;
  recent: { count: number; medianLikes: number; avgLikes: number; avgReplies: number; topLikes: number } | null;
}

// Cards for the same creator share one request per page load.
const cache = new Map<string, Promise<Profile | null>>();

/** The creator's public X profile, or null while loading or when X does not return it. */
export function useProfile(handle: string): { profile: Profile | null; loaded: boolean } {
  const [state, setState] = useState<{ key: string; profile: Profile | null } | null>(null);
  const key = handle.toLowerCase();
  useEffect(() => {
    let p = cache.get(key);
    if (!p) {
      p = fetch(`/api/xprofile?handle=${encodeURIComponent(handle)}`)
        .then((r) => (r.ok ? (r.json() as Promise<Profile>) : null))
        .catch(() => null);
      cache.set(key, p);
    }
    let live = true;
    p.then((profile) => live && setState({ key, profile }));
    return () => {
      live = false;
    };
  }, [key, handle]);
  return state?.key === key ? { profile: state.profile, loaded: true } : { profile: null, loaded: false };
}

/** A creator's settled record across the listed takes. */
export function record(takes: Take[], handle: string) {
  const mine = takes.filter((t) => t.handle.toLowerCase() === handle.toLowerCase());
  const settled = mine.filter((t) => t.resolution);
  const called = settled.filter((t) => t.resolution!.outcome === t.creatorSide).length;
  return { listed: mine.length, settled: settled.length, called };
}

/** 1888 -> "1.9K", 1_250_000 -> "1.3M". */
export function compact(n: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

/** "Jul 2024" from X's created_at. */
export function joined(createdAt: string): string {
  const d = new Date(createdAt);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

let verified: Promise<Set<number>> | null = null;

/** Whether the creator confirmed this take by logging in with X. Null while loading. */
export function useCreatorConfirmed(takeId: number): boolean | null {
  const [set, setSet] = useState<Set<number> | null>(null);
  useEffect(() => {
    if (!verified) {
      verified = fetch("/api/verified")
        .then((r) => (r.ok ? (r.json() as Promise<{ takeIds: number[] }>) : { takeIds: [] }))
        .then((b) => new Set(b.takeIds))
        .catch(() => new Set<number>());
      // Refetch on the next mount after a while, so a fresh claim shows up without a reload.
      setTimeout(() => (verified = null), 60_000);
    }
    let live = true;
    verified.then((s) => live && setSet(s));
    return () => {
      live = false;
    };
  }, []);
  return set ? set.has(takeId) : null;
}
