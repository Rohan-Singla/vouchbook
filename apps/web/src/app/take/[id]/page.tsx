import { Suspense } from "react";
import { TakeView } from "@/components/take-view";

export default function TakePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="label py-16">Loading take…</p>}>
      <TakeView params={params} />
    </Suspense>
  );
}
