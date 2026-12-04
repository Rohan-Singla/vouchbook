import { MyPositions } from "@/components/my-positions";

export default function MePage() {
  return (
    <div className="py-12">
      <h1 className="font-serif text-5xl">Your positions</h1>
      <p className="mt-3 max-w-xl text-[15px] text-paper-2">
        Stakes from challenges and shares from live markets, held by this browser&apos;s devnet wallet.
      </p>
      <MyPositions />
    </div>
  );
}
