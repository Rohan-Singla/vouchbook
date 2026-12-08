import { Suspense } from "react";
import { TakeView } from "@/components/take-view";

// Rendered client-side from live API data; see app/layout.tsx.
export const instant = false;

export default function TakePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ side?: string; amt?: string; tail?: string }> }) {
  return (
    <Suspense fallback={<p className="label py-16">Loading take…</p>}>
      <TakeView params={params} searchParams={searchParams} />
    </Suspense>
  );
}
