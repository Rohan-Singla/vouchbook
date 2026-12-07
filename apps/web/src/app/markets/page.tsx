import { Markets } from "@/components/markets";
import { TradeTicker } from "@/components/trade-ticker";

export const metadata = { title: "Markets · Vouchbook" };

export default function MarketsPage() {
  return (
    <div className="py-10">
      <TradeTicker className="mb-8" />
      <Markets />
    </div>
  );
}
