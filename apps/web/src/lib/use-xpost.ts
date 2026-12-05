"use client";
import { useEffect, useState } from "react";

export interface XPostData {
  id: string;
  text: string;
  createdAt: string;
  likes: number;
  replies: number;
  author: { handle: string; name: string; avatar: string | null; verified: boolean };
}

const cache = new Map<string, Promise<XPostData | null>>();

/** A public X post through /api/xpost. undefined while loading, null when X has nothing for the link. */
export function useXPost(url: string): XPostData | null | undefined {
  const [post, setPost] = useState<XPostData | null | undefined>(undefined);
  useEffect(() => {
    let p = cache.get(url);
    if (!p) {
      p = fetch(`/api/xpost?url=${encodeURIComponent(url)}`)
        .then((r) => (r.ok ? (r.json() as Promise<XPostData>) : null))
        .catch(() => null);
      cache.set(url, p);
    }
    let live = true;
    p.then((v) => live && setPost(v));
    return () => {
      live = false;
    };
  }, [url]);
  return post;
}
