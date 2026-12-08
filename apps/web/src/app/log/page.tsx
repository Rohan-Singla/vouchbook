import { LogCall } from "@/components/log-call";

export const metadata = { title: "Log a call · Vouchbook" };

export default function LogPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Log a call</h1>
      <p className="mt-2 max-w-2xl text-sm text-paper-2">
        Saw a creator call a price on X? Log it and it counts toward their public scorecard: hit or miss, checked against CoinGecko when the
        deadline passes. No market, no money. An admin reads every call first, and jokes stay on the record without counting toward the hit
        rate.
      </p>
      <div className="mt-8">
        <LogCall />
      </div>
    </div>
  );
}
