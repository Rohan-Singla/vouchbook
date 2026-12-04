import { Suspense } from "react";
import { CreatorRecord } from "@/components/creator-record";

export default function CreatorPage({ params }: { params: Promise<{ handle: string }> }) {
  return (
    <Suspense fallback={<p className="label py-16">Loading…</p>}>
      <CreatorRecord params={params} />
    </Suspense>
  );
}
