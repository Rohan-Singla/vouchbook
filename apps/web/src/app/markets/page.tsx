import { Markets } from "@/components/markets";

export const metadata = { title: "Markets · Vouchbook" };

export default function MarketsPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Markets</h1>
      <p className="mt-2 max-w-2xl text-sm text-paper-2">
        Every market is a creator&apos;s price call with a deadline. Back the creator if you think they&apos;re right, fade them if
        not. CoinGecko data settles it.
      </p>
      <div className="mt-8">
        <Markets />
      </div>
    </div>
  );
}
