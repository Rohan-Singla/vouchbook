import { ReviewQueue } from "@/components/review-queue";

export const metadata = { title: "Review queue · Vouchbook", robots: { index: false } };

export default function ReviewPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Review queue</h1>
      <p className="mt-2 max-w-2xl text-sm text-paper-2">Approve a submission and the keeper opens the market on-chain within a minute.</p>
      <div className="mt-8">
        <ReviewQueue />
      </div>
    </div>
  );
}
