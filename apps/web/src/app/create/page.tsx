import { SubmitForm } from "@/components/submit-form";

export const metadata = { title: "Create a market · Vouchbook" };

export default function SubmitPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Create a market</h1>
      <p className="mt-2 max-w-2xl text-sm text-paper-2">
        Saw a creator make a price call on X? Turn it into a market. A reviewer checks it, then it opens for backers and faders.
      </p>
      <div className="mt-8">
        <SubmitForm />
      </div>
    </div>
  );
}
