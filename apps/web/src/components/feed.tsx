"use client";
import { useTakes } from "@/lib/use-takes";
import type { Take } from "@/lib/takes";
import { TakeRow } from "./take-row";

const SECTIONS: { title: string; phases: Take["phase"][] }[] = [
  { title: "Open for challenge", phases: ["challenge", "launching"] },
  { title: "Live", phases: ["live", "observing", "resolving"] },
  { title: "Settled", phases: ["resolved", "refunded", "void", "cancelled"] },
];

export function Feed() {
  const { takes, error } = useTakes();
  if (error && !takes) return <p className="num py-10 text-sm text-fade">Could not reach devnet: {error}</p>;
  if (!takes) return <FeedSkeleton />;
  if (takes.length === 0) return <p className="py-10 text-paper-2">No takes yet.</p>;

  return (
    <div>
      {SECTIONS.map(({ title, phases }) => {
        const rows = takes.filter((t) => phases.includes(t.phase));
        if (rows.length === 0) return null;
        return (
          <section key={title} className="mt-12">
            <h2 className="label flex items-center justify-between border-b border-rule pb-3">
              <span>{title}</span>
              <span className="num">{rows.length}</span>
            </h2>
            {rows.map((t) => (
              <TakeRow key={t.id} take={t} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function FeedSkeleton() {
  return (
    <div className="mt-12 space-y-10" aria-busy>
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid gap-6 md:grid-cols-12">
          <div className="space-y-3 md:col-span-8">
            <div className="h-3 w-40 bg-ink-3" />
            <div className="h-8 w-5/6 bg-ink-3" />
            <div className="h-3 w-64 bg-ink-3" />
          </div>
          <div className="space-y-3 md:col-span-4">
            <div className="h-1.5 w-full bg-ink-3" />
            <div className="h-3 w-32 bg-ink-3" />
          </div>
        </div>
      ))}
    </div>
  );
}
