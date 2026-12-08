import { TELEGRAM_URL } from "@backtake/shared";
import { FeedbackForm } from "@/components/feedback-form";

export const metadata = { title: "Feedback · Vouchbook" };

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from = "" } = await searchParams;
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Feedback</h1>
      <p className="mt-2 max-w-xl text-sm text-paper-2">
        Bugs, ideas, a creator call you want listed. It goes straight to the person building this. Follow{" "}
        <a href="https://x.com/vouchbook" target="_blank" rel="noreferrer" className="text-paper underline underline-offset-2">
          @vouchbook
        </a>{" "}
        for updates, join the{" "}
        <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" className="text-paper underline underline-offset-2">
          Telegram group
        </a>{" "}
        to talk to other traders, or reach{" "}
        <a href="https://x.com/rohanbuilds" target="_blank" rel="noreferrer" className="text-paper underline underline-offset-2">
          @rohanbuilds on X
        </a>
        .
      </p>
      <div className="mt-8">
        <FeedbackForm from={from} />
      </div>
    </div>
  );
}
