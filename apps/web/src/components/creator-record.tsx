"use client";
import { use } from "react";
import { useTakes } from "@/lib/use-takes";
import { TakeRow } from "./take-row";

/** Every take we listed for this creator, settled or not. No ranking: a complete record. */
export function CreatorRecord({ params }: { params: Promise<{ handle: string }> }) {
  const handle = decodeURIComponent(use(params).handle).replace(/^@/, "");
  const { takes } = useTakes();
  const mine = takes?.filter((t) => t.handle.toLowerCase() === handle.toLowerCase()) ?? null;
  const settled = mine?.filter((t) => t.resolution) ?? [];
  const right = settled.filter((t) => t.resolution!.outcome === t.creatorSide).length;

  return (
    <div className="py-12">
      <p className="label">Creator</p>
      <h1 className="mt-2 font-serif text-6xl italic">@{handle}</h1>
      {mine && (
        <p className="num mt-4 text-sm text-paper-2">
          {mine.length} takes listed · {settled.length} settled ·{" "}
          <span className="text-back">{right} called</span> · <span className="text-fade">{settled.length - right} missed</span>
        </p>
      )}
      <p className="mt-2 max-w-xl text-xs leading-relaxed text-paper-3">
        Only the calls listed here. This is not a measure of the creator&apos;s overall forecasting record.
      </p>
      <div className="mt-8 border-t border-rule">{mine?.map((t) => <TakeRow key={t.id} take={t} />)}</div>
    </div>
  );
}
