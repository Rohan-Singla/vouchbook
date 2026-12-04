import { Portfolio } from "@/components/portfolio";

export const metadata = { title: "Portfolio · Vouchbook" };

export default function PortfolioPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Portfolio</h1>
      <p className="mt-2 text-sm text-paper-2">Your positions, shares and profit and loss across every market.</p>
      <div className="mt-8">
        <Portfolio />
      </div>
    </div>
  );
}
