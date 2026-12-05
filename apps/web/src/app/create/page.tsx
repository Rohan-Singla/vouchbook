import { SubmitForm } from "@/components/submit-form";

export const metadata = { title: "Create a market · Vouchbook" };

export default function SubmitPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Create a market</h1>
      <p className="mt-2 max-w-2xl text-sm text-paper-2">
        Made a price call on X? Stand behind it. Paste your own post, set the terms, and once a reviewer checks them it opens for
        backers and faders. Only the post&apos;s author can list it, so nobody can turn someone else&apos;s joke into a market.
      </p>
      <div className="mt-8">
        <SubmitForm />
      </div>
    </div>
  );
}
