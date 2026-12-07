import { SubmitForm } from "@/components/submit-form";

export const metadata = { title: "Create a market · Vouchbook" };

export default function SubmitPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Create a market</h1>
      <p className="mt-2 max-w-2xl text-sm text-paper-2">
        Saw a price call on X, or made one? Paste the post, set the terms, and once a reviewer checks them it opens for backers and
        faders. A reviewer turns down jokes and offhand posts. The creator does not need to be involved; if they list their own call, the market shows as confirmed by the creator.
      </p>
      <div className="mt-8">
        <SubmitForm />
      </div>
    </div>
  );
}
