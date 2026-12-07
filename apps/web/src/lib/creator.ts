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

interface Listings {
  confirmed: Set<number>;
  listedBy: Map<number, string>;
}
let listings: Promise<Listings> | null = null;

/**
 * Who listed a take: confirmed when the creator listed it logged in with X, and the X handle that
 * listed it (the creator's own, or a community member's). Null while loading.
 */
export function useListing(takeId: number): { confirmed: boolean; listedBy: string | null } | null {
  const [all, setAll] = useState<Listings | null>(null);
  useEffect(() => {
    if (!listings) {
      listings = fetch("/api/verified")
        .then((r) => (r.ok ? (r.json() as Promise<{ takeIds: number[]; listedBy?: Record<string, string> }>) : { takeIds: [] }))
        .then((b) => ({
          confirmed: new Set(b.takeIds),
          listedBy: new Map(Object.entries(b.listedBy ?? {}).map(([k, v]) => [Number(k), v])),
        }))
        .catch(() => ({ confirmed: new Set<number>(), listedBy: new Map<number, string>() }));
      // Refetch on the next mount after a while, so a fresh claim shows up without a reload.
      setTimeout(() => (listings = null), 60_000);
    }
    let live = true;
    listings.then((l) => live && setAll(l));
    return () => {
      live = false;
    };
  }, []);
  return all ? { confirmed: all.confirmed.has(takeId), listedBy: all.listedBy.get(takeId) ?? null } : null;
}

/** Whether the creator confirmed this take by logging in with X. Null while loading. */
export function useCreatorConfirmed(takeId: number): boolean | null {
  return useListing(takeId)?.confirmed ?? null;
}
