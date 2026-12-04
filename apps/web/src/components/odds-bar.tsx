import { pct } from "@/lib/format";

/** Back vs Fade split. `back` is the probability the creator is right. */
export function OddsBar({ back, size = "md" }: { back: number | null; size?: "sm" | "md" }) {
  const b = back ?? 0.5;
  const h = size === "sm" ? "h-1" : "h-1.5";
  return (
    <div className="w-full">
      <div className={`flex ${h} w-full gap-px overflow-hidden`}>
        <div className="bg-back transition-[width] duration-500 ease-out-quick" style={{ width: `${b * 100}%` }} />
        <div className="flex-1 bg-fade/80" />
      </div>
      {size === "md" && (
        <div className="num mt-1.5 flex justify-between text-xs">
          <span className="text-back">{back === null ? "no orders yet" : `${pct(b)} back`}</span>
          <span className="text-fade">{back === null ? "" : `${pct(1 - b)} fade`}</span>
        </div>
      )}
    </div>
  );
}
