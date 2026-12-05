import Link from "next/link";
import { FeaturedMarket, LandingStats } from "@/components/landing-live";
import { Markets } from "@/components/markets";
import { CallsWall } from "@/components/calls-wall";

// Rendered client-side from live API data; see app/layout.tsx.
export const instant = false;

const STEPS = [
  ["A creator makes a call", "A price call from X, like “SOL above $70 by Friday”, is listed as a Yes/No market with a price line, a deadline and the exact pool that resolves it. The creator's words and the terms are written on-chain."],
  ["Back them or fade them", "In the pre-market, buy Back if you think the creator is right or Fade if not. When it ends, an opening auction fills every crossing order at one price, which sets the opening odds. If that fills less than the creator's minimum, no order is filled and no money moves."],
  ["It becomes a live market", "When the pre-market ends, an opening auction sets one price for every early order, and an order book opens. Anyone can buy or sell Yes and No shares until trading ends, and the odds are the last traded price."],
  ["CoinGecko resolves it", "At the deadline, CoinGecko data decides Yes or No: the average of the pool's 1-minute closes for most markets, or the high or low, two coins' moves, or the Fear & Greed index, depending on the type. The price and the evidence are recorded on chain, and each winning share pays 1 mUSDC."],
];

// The steps walk through the phase colours: listing, challenge, live market, settlement.
const STEP_TONE = [
  ["border-t-paper-3", "text-paper-2"],
  ["border-t-gold", "text-gold"],
  ["border-t-back", "text-back"],
  ["border-t-sky", "text-sky"],
];

// Stated plainly on the landing page: what this devnet build does not do yet, and where it goes.
const LIMITS = [
  ["Devnet and play money", "Nothing is audited and mUSDC has no value."],
  ["A trusted resolver", "A disclosed key reports the CoinGecko price. The program derives the outcome and the evidence is public, but no oracle checks the price on chain."],
  ["A trusted matcher", "Our matcher can only settle orders you signed, at your price or better, but it could delay or skip them. You can always cancel on chain and withdraw."],
  ["Manual review", "An admin approves every market before it opens."],
  ["Thin markets", "Liquidity is the pre-market plus a house market maker on devnet, and one wallet can meet the minimum alone."],
  ["Creator identity", "The wallet that lists a market takes the creator's fee, but other wallets a creator owns are not linked, so a creator could fade their own call unseen."],
  ["Six market types", "Above, below, range, hit, outperform and Fear & Greed. Free-form calls are not supported."],
];

const NEXT = [
  ["Mainnet", "Real USDC after an audit of the exchange and registry programs."],
  ["Trust-minimised resolution", "Verify the price on chain instead of trusting one key."],
  ["Batched settlement", "Several matches per transaction, so one busy market settles faster."],
  ["Sybil resistance", "A minimum number of distinct wallets before a market goes live."],
  ["Instant markets", "Seeded by outside market makers, so a call trades the moment it is posted."],
  ["Any call", "Turn a free-form post into terms, with alerts when a market goes live or resolves."],
];

const FAIR = [
  ["Terms can't move", "Price line, deadline, pool and resolution rule are hashed and stored on Solana before anyone trades. The page re-checks the hash in your browser."],
  ["One trade can't flip it", "A price-level market resolves on the mean of several 1-minute closes, not a single print, and trading stops before that window opens."],
  ["Evidence you can open", "Every resolution stores the public CoinGecko URL it read and a hash of the response, so anyone can check the number."],
];

export default function Landing() {
  return (
    <div>
      <section className="grid grid-cols-1 items-center gap-10 py-14 lg:grid-cols-12 lg:py-20">
        <div className="lg:col-span-7">
          <p className="label">Prediction markets on creators&apos; price calls · Solana devnet</p>
          <h1 className="mt-5 text-[44px] font-semibold leading-[1.02] tracking-tight md:text-[64px]">
            Creators call prices.
            <br />
            <span className="font-serif font-normal italic text-back">Now they stand behind them.</span>
          </h1>
          <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-paper-2">
            Vouchbook turns a call on X into a market with a deadline. The creator lists it under their own name, you back them or fade
            them, and real price data from CoinGecko decides who was right.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/markets" className="rounded-[4px] bg-back px-5 py-3 text-sm font-semibold text-on-accent hover:bg-back/90">
              Browse markets
            </Link>
            <a href="#how" className="rounded-[4px] border border-rule px-5 py-3 text-sm text-paper-2 hover:border-paper-3 hover:text-paper">
              How it works
            </a>
          </div>
          <p className="mt-4 text-xs text-paper-3">No wallet? Create one with your X account and get test mUSDC. Or connect Phantom, Solflare or Backpack set to devnet.</p>
        </div>
        <div className="lg:col-span-5">
          <FeaturedMarket />
        </div>
      </section>

      <LandingStats />

      <section className="py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Calls on X, every day</h2>
            <p className="mt-2 max-w-xl text-sm text-paper-2">
              People post price targets all the time and rarely answer for them. If one of these is yours, list it as a market
              with a deadline, settled by CoinGecko data. Only the author of a post can list it.
            </p>
          </div>
          <Link href="/create" className="text-sm text-paper-2 hover:text-paper">
            List your own call →
          </Link>
        </div>
        <CallsWall />
      </section>

      <section id="how" className="scroll-mt-8 border-t border-rule py-20">
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <ol className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([t, d], i) => (
            <li key={t} className={`card border-t-2 p-5 ${STEP_TONE[i][0]}`}>
              <span className={`num text-xs ${STEP_TONE[i][1]}`}>0{i + 1}</span>
              <h3 className="mt-3 text-[15px] font-medium">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-paper-2">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-rule py-16">
        <div className="flex items-end justify-between gap-4">
          <h2 className="text-2xl font-semibold tracking-tight">Markets closing soon</h2>
          <Link href="/markets" className="text-sm text-paper-2 hover:text-paper">See all →</Link>
        </div>
        <div className="mt-2">
          <Markets limit={3} filterable={false} />
        </div>
      </section>

      <section className="border-t border-rule py-16">
        <h2 className="text-2xl font-semibold tracking-tight">Why the outcome is fair</h2>
        <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-3">
          {FAIR.map(([t, d]) => (
            <div key={t}>
              <h3 className="text-[15px] font-medium">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-paper-2">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-rule py-16">
        <h2 className="text-2xl font-semibold tracking-tight">Where it stands</h2>
        <p className="mt-2 max-w-xl text-sm text-paper-2">This is a hackathon build on devnet. Here is what it does not do yet, and what comes next.</p>
        <div className="mt-8 grid grid-cols-1 gap-10 md:grid-cols-2">
          {(
            [
              ["Limits today", LIMITS, "text-gold"],
              ["Next", NEXT, "text-back"],
            ] as const
          ).map(([title, items, tone]) => (
            <div key={title}>
              <p className="label">
                <span className={tone}>{title}</span>
              </p>
              <ul className="mt-4 space-y-4">
                {items.map(([t, d]) => (
                  <li key={t}>
                    <h3 className="text-[15px] font-medium">{t}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-paper-2">{d}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="card my-8 flex flex-col items-start justify-between gap-6 p-8 md:flex-row md:items-center">
        <div>
          <h2 className="font-serif text-3xl italic">Think they&apos;re wrong?</h2>
          <p className="mt-2 text-sm text-paper-2">Everything runs on devnet with test dollars. Nothing to lose but your record.</p>
        </div>
        <Link href="/markets" className="rounded-[4px] bg-paper px-5 py-3 text-sm font-semibold text-ink">
          Find a take to fade
        </Link>
      </section>
    </div>
  );
}
