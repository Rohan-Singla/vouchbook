"use client";
import { useId } from "react";
import { Info } from "@/components/info";
import { ODDS_FORMATS, useBookmarks, useOddsFormat } from "@/lib/prefs";

/** Star that adds a market to this browser's watchlist. */
export function BookmarkButton({ id, className = "" }: { id: number; className?: string }) {
  const { ids, toggle } = useBookmarks();
  const on = ids.has(id);
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(id);
      }}
      aria-pressed={on}
      aria-label={on ? "Remove from watchlist" : "Add to watchlist"}
      title={on ? "Remove from watchlist" : "Add to watchlist"}
      className={`grid size-7 place-items-center rounded-[3px] transition-colors ${on ? "text-gold" : "text-paper-3 hover:text-paper"} ${className}`}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
        <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />
      </svg>
    </button>
  );
}

/** How prices are shown everywhere: cents, chance or decimal odds. Display only. */
export function OddsFormatPicker({ stacked = false }: { stacked?: boolean }) {
  const [format, setFormat] = useOddsFormat();
  const id = useId();
  return (
    <div className={`label flex gap-2 ${stacked ? "flex-col" : "items-center"}`}>
      <span className="flex items-center">
        <label htmlFor={id}>Show odds as</label>
        <Info>
          The same number three ways. Price: what one share costs, a winning share pays $1. Chance: the market&apos;s probability. Decimal payout: what each 1
          staked returns if right.
        </Info>
      </span>
      <select
        id={id}
        value={format}
        onChange={(e) => setFormat(e.target.value as typeof format)}
        className="num rounded-[3px] border border-rule bg-ink-2 px-2 py-1 text-xs normal-case tracking-normal text-paper outline-none focus:border-paper-3"
      >
        {ODDS_FORMATS.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label} ({f.example})
          </option>
        ))}
      </select>
    </div>
  );
}
