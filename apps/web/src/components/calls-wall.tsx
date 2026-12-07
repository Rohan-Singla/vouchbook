"use client";
import Link from "next/link";
import { Reveal } from "./motion";
import { XPostCard } from "./x-post";

/**
 * Real, public price calls from X, each checked through X's embed endpoint on 2026-12-05.
 * Nothing here is a Vouchbook market yet. Anyone signed in with X can list one for review.
 */
const CALLS = [
  "https://x.com/CoinMarketCap/status/1997238860313395709",
  "https://x.com/alicharts/status/2086496309767237941",
  "https://x.com/amonyx/status/2016811392334954698",
  "https://x.com/vaneck_us/status/1887560252117426452",
  "https://x.com/Zaynnode/status/2103524410434982097",
  "https://x.com/CoinMarketCap/status/2075962091194790039",
];

export function CallsWall() {
  return (
    <div className="mt-8 columns-1 gap-4 md:columns-2 lg:columns-3">
      {CALLS.map((url, i) => (
        <Reveal key={url} index={i} className="mb-4 break-inside-avoid">
          <XPostCard
            url={url}
            clamp
            footer={
              <Link
                href={`/create?post=${encodeURIComponent(url)}`}
                className="mt-3 rounded-[8px] border border-rule py-2 text-center text-sm text-paper hover:border-paper-3"
              >
                List this call
              </Link>
            }
          />
        </Reveal>
      ))}
    </div>
  );
}
