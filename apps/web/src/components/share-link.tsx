"use client";
import { xIntent } from "@/lib/share";

/** "Share on X" as a compose link. */
export function ShareLink({ text, path, label = "Share on X", className = "" }: { text: string; path: string; label?: string; className?: string }) {
  return (
    <a href={xIntent(text, path)} target="_blank" rel="noreferrer" className={className || "text-xs text-paper underline underline-offset-2 hover:text-back"}>
      {label} ↗
    </a>
  );
}
