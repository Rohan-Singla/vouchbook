import { Suspense } from "react";
import { TakeView } from "@/components/take-view";

// Rendered client-side from live API data; see app/layout.tsx.
export const instant = false;

// The segment is "<id>-<words>"; only the id is read, and the page swaps in the current words once the
// market loads, so an old or shortened link still lands.
export default function MarketPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ side?: string; amt?: string; tail?: string }> }) {
  return (
    <Suspense fallback={<p className="label py-16">Loading market…</p>}>
      <TakeView params={params} searchParams={searchParams} />
    </Suspense>
  );
}
