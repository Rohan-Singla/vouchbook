"use client";
import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    twttr?: { widgets: { load: (el?: HTMLElement) => Promise<unknown> } };
  }
}

const WIDGETS = "https://platform.twitter.com/widgets.js";
let loading: Promise<void> | null = null;
function loadWidgets(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = WIDGETS;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("X embed script did not load"));
    document.body.appendChild(s);
  });
  return loading;
}

/**
 * One of our own posts on X, embedded with X's player so its video plays inline. X's script is
 * only fetched when the embed scrolls near the viewport, so visitors who never reach it load
 * nothing from X. Until then, and if the script is blocked, the post shows as a plain quote with a
 * link, which is X's documented fallback markup.
 */
export function XEmbed({ url, text, className }: { url: string; text: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        loadWidgets()
          .then(() => window.twttr?.widgets.load(el))
          .then(() => setReady(true))
          .catch(() => {});
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={className}>
      <blockquote className="twitter-tweet" data-theme="dark" data-dnt="true" data-conversation="none" data-align="center">
        <p lang="en" dir="ltr" className={ready ? "" : "text-sm leading-relaxed text-paper-2"}>
          {text}
        </p>
        <a href={url} className={ready ? "" : "mt-3 inline-block text-xs text-paper-3 underline underline-offset-2"}>
          Watch on X ↗
        </a>
      </blockquote>
    </div>
  );
}
