"use client";
import { useEffect, useState } from "react";
import type { Article } from "@/app/api/news/route";
import { ago } from "@/lib/format";
import { useNow } from "@/lib/use-takes";

export function useNews(coin: string | null | undefined) {
  const [rows, setRows] = useState<Article[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (coin === undefined) return;
    let live = true;
    setRows(null);
    fetch(`/api/news${coin ? `?coin=${coin}` : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((b) => live && setRows(b.articles))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [coin]);
  return { rows, error };
}

/** Headlines from CoinGecko's news feed. Links open the publisher's page. */
export function NewsList({ rows, error, limit, compact = false }: { rows: Article[] | null; error: boolean; limit?: number; compact?: boolean }) {
  const now = useNow();
  if (error) return <p className="py-4 text-sm text-paper-3">News is unavailable right now.</p>;
  if (!rows) return <p className="label py-4">Loading headlines…</p>;
  if (!rows.length) return <p className="py-4 text-sm text-paper-2">No headlines in the last three days.</p>;
  const ts = (a: Article) => Math.floor(Date.parse(a.postedAt) / 1000);
  return (
    <ul className="divide-y divide-rule">
      {rows.slice(0, limit).map((a) => (
        <li key={a.url}>
          <a href={a.url} target="_blank" rel="noreferrer" className="group flex gap-4 py-3">
            {!compact && a.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.image} alt="" width={96} height={64} className="hidden h-16 w-24 shrink-0 rounded-[4px] border border-rule object-cover sm:block" />
            )}
            <span className="min-w-0">
              <span className={`block leading-snug text-paper group-hover:underline ${compact ? "text-sm" : "text-[15px]"}`}>{a.title}</span>
              <span className="label mt-1 block">
                {a.source || "news"}
                {a.type === "guide" && " · guide"} · {ago(ts(a), now)}
              </span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
