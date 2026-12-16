"use client";
import { marketPath } from "@/lib/market-path";
import { claimText, valueText } from "@/lib/market-text";
import { useState } from "react";
import { bytesToHex } from "@noble/hashes/utils";
import { fullTime, musdc, usdObserved } from "@/lib/format";
import { isTrade } from "@backtake/shared";
import type { Take } from "@/lib/takes";
import { Stamp } from "./motion";

/** The permanent record of a settled take: what was called, what happened, and the evidence. */
export function Receipt({ take }: { take: Take }) {
  const r = take.resolution!;
  const right = r.outcome === take.creatorSide;
  // A near-tie must not read as "settled at $67.5 against $67.5".
  const priced = take.kind !== "fear-greed" && take.kind !== "outperform";
  const shown = priced ? usdObserved(r.observed, take.threshold, take.upper, take.stop) : valueText(take, r.observed);
  const [copied, setCopied] = useState(false);

  const url = typeof window !== "undefined" ? `${window.location.origin}${marketPath(take)}` : "";
  const text = `@${take.handle} called it: ${claimText(take)}. It resolved at ${shown}: ${
    right ? "called it" : "missed"
  }. Receipt:`;

  return (
    <div className="slip overflow-hidden">
      <div className="flex items-center justify-between border-b border-dashed border-rule px-5 py-3">
        <span className="label">Receipt · take #{take.id}</span>
        <span className="label">{fullTime(r.resolvedAt)}</span>
      </div>
      <div className="grid gap-6 px-5 py-6 sm:grid-cols-[1fr_auto]">
        <div>
          <p className="text-sm text-paper-2">
            @{take.handle} said {claimText(take)}, at {fullTime(take.deadlineTs)}.
          </p>
          <p className="num mt-4 text-4xl">{shown}</p>
          <p className="label mt-1">{take.kind === "fear-greed" ? "index for the day" : take.kind === "outperform" ? "relative change since the pre-market ended" : take.kind === "hit-high" ? "highest price in the period" : take.kind === "hit-low" ? "lowest price in the period" : isTrade(take.kind) ? "deciding price: first level reached, or the deadline close" : `resolution price · ${Math.round(take.windowSecs / 60)}-minute mean`}</p>
        </div>
        <Stamp
          className={`w-fit self-start border-2 px-3 py-1.5 font-mono text-sm font-medium uppercase tracking-[0.12em] ${
            right ? "border-back text-back" : "border-fade text-fade"
          }`}
        >
          {right ? "Called it" : "Missed"}
        </Stamp>
      </div>
      <dl className="num divide-y divide-dashed divide-rule border-t border-dashed border-rule px-5 text-xs">
        <Line k="Backed the creator" v={musdc(take.backTotal)} />
        <Line k="Faded the creator" v={musdc(take.fadeTotal)} />
        <Line
          k="Evidence"
          v={
            <a href={r.evidenceUri} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2 hover:decoration-paper-3">
              CoinGecko data ↗
            </a>
          }
        />
        <Line k="Evidence hash" v={<span title={bytesToHex(r.evidenceHash)}>{bytesToHex(r.evidenceHash).slice(0, 20)}…</span>} />
      </dl>
      <div className="flex gap-2 border-t border-dashed border-rule px-5 py-4">
        <a
          href={`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`}
          target="_blank"
          rel="noreferrer"
          className="rounded-[2px] bg-paper px-3 py-2 text-xs font-semibold text-ink"
        >
          Share on X
        </a>
        <button
          onClick={() => {
            navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          className="rounded-[2px] border border-rule px-3 py-2 text-xs text-paper-2 hover:border-paper-3"
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}

function Line({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between py-2.5">
      <dt className="text-paper-3">{k}</dt>
      <dd className="text-paper-2">{v}</dd>
    </div>
  );
}
