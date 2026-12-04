import { Feed } from "@/components/feed";

export default function Home() {
  return (
    <>
      <section className="grid grid-cols-1 gap-6 border-b border-rule py-14 md:grid-cols-12">
        <h1 className="font-serif text-5xl leading-[1.02] md:col-span-8 md:text-[56px]">
          Creators make calls on X. <span className="italic text-paper-2">Here they have to stand behind them.</span>
        </h1>
        <p className="self-end text-[15px] leading-relaxed text-paper-2 md:col-span-4">
          Each take is a price call turned into a contract with a deadline and a CoinGecko price source. Back the
          creator or fade them. When the challenge closes, the pot becomes a live market until the deadline.
        </p>
      </section>
      <Feed />
    </>
  );
}
