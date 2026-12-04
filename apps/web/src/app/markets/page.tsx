import Link from "next/link";
import { Markets } from "@/components/markets";

export const metadata = { title: "Markets · Vouchbook" };

export default function MarketsPage() {
  return (
    <div className="py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Markets</h1>
        <Link href="/create" className="rounded-[4px] border border-rule px-4 py-2 text-sm text-paper hover:border-paper-3">
          Create a market
        </Link>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-paper-2">
        Every market is a creator&apos;s price call with a deadline. Back the creator if you think they&apos;re right, fade them if
        not. CoinGecko data resolves it.
      </p>
      <div className="mt-8">
        <Markets />
      </div>
    </div>
  );
}
