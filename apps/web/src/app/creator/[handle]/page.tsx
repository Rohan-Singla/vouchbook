import { Suspense } from "react";
import { CreatorRecord } from "@/components/creator-record";

// Rendered client-side from live API data; see app/layout.tsx.
export const instant = false;

export default function CreatorPage({ params }: { params: Promise<{ handle: string }> }) {
  return (
    <Suspense fallback={<p className="label py-16">Loading…</p>}>
      <CreatorRecord params={params} />
    </Suspense>
  );
}
