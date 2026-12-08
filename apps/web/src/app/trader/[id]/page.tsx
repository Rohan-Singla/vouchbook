import { Suspense } from "react";
import { TraderProfile } from "@/components/trader-profile";

// Rendered client-side from live API data; see app/layout.tsx.
export const instant = false;

export default function TraderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="label py-16">Loading…</p>}>
      <TraderProfile params={params} />
    </Suspense>
  );
}
