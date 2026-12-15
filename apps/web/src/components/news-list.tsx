"use client";
import { useEffect, useState } from "react";
import type { Article } from "@backtake/shared";
import { ago } from "@/lib/format";
import { useNow } from "@/lib/use-takes";
import { CgLink } from "./cg-credit";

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
    <>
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
      <p className="label pt-2">News via <CgLink /></p>
    </>
  );
}

function Thumb({ a, className }: { a: Article; className: string }) {
  return a.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={a.image} alt="" loading="lazy" className={`shrink-0 bg-ink-3 object-cover ${className}`} />
  ) : (
    <span className={`grid shrink-0 place-items-center bg-ink-3 text-sm text-paper-3 ${className}`}>{(a.source || "N").slice(0, 1)}</span>
  );
}

/** A market's headlines: the newest as a lead story with its image, the rest as a grid with thumbnails. */
export function NewsGrid({ rows, error, limit }: { rows: Article[] | null; error: boolean; limit: number }) {
  const now = useNow();
  if (error) return <p className="py-4 text-sm text-paper-3">News is unavailable right now.</p>;
  if (!rows) return <div className="mt-4 h-[180px] animate-pulse rounded-[12px] bg-ink-2" aria-busy />;
  if (!rows.length) return <p className="py-4 text-sm text-paper-2">No headlines in the last three days.</p>;
  const meta = (a: Article) => `${a.source || "News"}${a.type === "guide" ? " · Guide" : ""} · ${ago(Math.floor(Date.parse(a.postedAt) / 1000), now)}`;
  const [lead, ...rest] = rows.slice(0, limit);
  return (
    <div className="mt-4">
      <a href={lead.url} target="_blank" rel="noreferrer" className="group grid grid-cols-1 gap-4 rounded-[12px] border border-rule bg-ink-2 p-3 hover:border-paper-3 sm:grid-cols-[260px_1fr]">
        <Thumb a={lead} className="aspect-[16/9] w-full rounded-[8px]" />
        <span className="flex min-w-0 flex-col py-1">
          <span className="text-xs text-paper-3">{meta(lead)}</span>
          <span className="mt-2 text-lg font-semibold leading-snug text-paper group-hover:underline">{lead.title}</span>
          <span className="mt-auto pt-3 text-sm text-paper-2">Read on {lead.source || "the publisher"} ↗</span>
        </span>
      </a>
      {rest.length > 0 && (
        <ul className="mt-2 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          {rest.map((a) => (
            <li key={a.url}>
              <a href={a.url} target="_blank" rel="noreferrer" className="group flex gap-3 rounded-[8px] p-2 hover:bg-ink-2">
                <Thumb a={a} className="h-14 w-[88px] rounded-[6px]" />
                <span className="min-w-0">
                  <span className="line-clamp-2 text-sm font-medium leading-snug text-paper group-hover:underline">{a.title}</span>
                  <span className="mt-1 block truncate text-xs text-paper-3">{meta(a)}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
