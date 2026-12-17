import Link from "next/link";
import { TELEGRAM_URL } from "@backtake/shared";
import { FeaturedMarket, LandingStats } from "@/components/landing-live";
import { CallsWall } from "@/components/calls-wall";
import { Reveal, Rise } from "@/components/motion";
import { XEmbed } from "@/components/x-embed";
import { TradeTicker } from "@/components/trade-ticker";
import { LiveFloor } from "@/components/live-floor";

/** The launch video, posted from @vouchbook. */
const LAUNCH_POST = "https://x.com/vouchbook/status/2130400966931583116";

/* ─────────────────────────────────────────────────────────
 * LANDING STORYBOARD
 *
 * Header and the hero buttons never wait: they are there on first paint.
 *
 *    0ms   eyebrow label rises in
 *   80ms   headline line 1 rises in
 *  200ms   headline line 2 (serif, lime) rises in
 *  320ms   intro paragraph rises in
 *  380ms   featured market slides in from the right
 *  480ms   stats row rises in, its numbers count up
 *  560ms   live trade ticker rises in and starts scrolling
 *  scroll  each section below reveals once as it enters the view;
 *          cards inside stagger 80ms apart
 * ───────────────────────────────────────────────────────── */
const TIMING = {
  eyebrow: 0,
  line1: 80,
  line2: 200,
  intro: 320,
  featured: 380,
  stats: 480,
  ticker: 560,
};

// Rendered client-side from live API data; see app/layout.tsx.
export const instant = false;

const STEPS = [
  ["A creator makes a call", "A price call from X, like “SOL above $70 by Friday”, is listed as a Yes/No market with a price line, a deadline and the exact pool that resolves it. The creator's words and the terms are written on-chain."],
  ["Back them or fade them", "In the pre-market, buy Back if you think the creator is right or Fade if not. Early orders set the opening odds. If they miss the market's minimum to go live or one side gets no orders, everyone is refunded."],
  ["It becomes a live market", "When the pre-market ends, its pool seeds a pm-AMM market. Anyone can buy or sell Yes and No shares until trading ends, and the odds move with every trade."],
  ["CoinGecko resolves it", "At the deadline, CoinGecko data decides Yes or No: the average of the pool's 1-minute closes for most markets, or the high or low, which of a trade's take profit and stop trades first, two coins' moves, or the Fear & Greed index, depending on the type. The price and the evidence are recorded on-chain, and winners claim."],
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
  ["Beta, devnet and play money", "Nothing is audited, mUSDC has no value, and things change often."],
  ["A speed limit per market", "Every trade is a swap against one pm-AMM pool, so a single market handles about 55 trades a second, and each trade is its own wallet transaction with a network fee. Different markets run in parallel."],
  ["Limited X data", "We read posts and profiles through X's free public embed pages, not the paid X API. They are rate limited, sometimes return nothing (follower counts show n/a), and can stop working without notice."],
  ["Thin markets", "A market is only as deep as its pre-market, and one wallet can meet the minimum alone."],
  ["A fixed set of market types", "Above or below, up or down, range, hit, drop to, outperform, Fear & Greed, and long or short trades. Free-form calls are not supported."],
];

const NEXT = [
  ["Mainnet", "Real USDC after an audit of the registry program."],
  ["Creators paid for being right", "Every live trade pays a 2% fee; half goes to pm-AMM. Of the other 1%: 0.4% to the person who made the call, only if it comes true, claimed by signing in with X even if someone else listed it; 0.2% to whoever listed the market; 0.2% to Vouchbook; 0.2% to pre-market winners, who also get the creator's share when the call is wrong. Shown on devnet, paid on mainnet."],
  ["Busier markets", "An order book with on-chain settlement: orders are free signed messages, and only matched trades touch the chain."],
  ["Paid X API access", "We already read X through its free public embeds, which are rate limited. The paid X API means reliable posts, profiles and follower counts, and spotting new calls as they are posted."],
  ["A Vouchbook API", "A public API so other apps, bots and dashboards can build on Vouchbook: markets, live odds, receipts and creator track records."],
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
          <Rise delay={TIMING.eyebrow}>
            <p className="label">Prediction markets on creators&apos; price calls · Solana devnet · Beta</p>
          </Rise>
          <h1 className="mt-5 text-[44px] font-semibold leading-[1.02] tracking-tight md:text-[64px]">
            <Rise delay={TIMING.line1} y={16}>
              Talk is cheap.
            </Rise>
            <Rise delay={TIMING.line2} y={16}>
              <span className="font-serif font-normal italic text-back">Now it has odds.</span>
            </Rise>
          </h1>
          <Rise delay={TIMING.intro}>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-paper-2">
              Every big price call on crypto Twitter becomes a market. Back the ones you believe, fade the ones you don&apos;t, and
              watch the scoreboard: CoinGecko data decides who was actually right.
            </p>
          </Rise>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/markets" className="press rounded-[4px] bg-back px-5 py-3 text-sm font-semibold text-on-accent hover:bg-back/90">
              Start with 1,000 free mUSDC
            </Link>
            <a href="#how" className="rounded-[4px] border border-rule px-5 py-3 text-sm text-paper-2 hover:border-paper-3 hover:text-paper">
              How it works
            </a>
          </div>
          <p className="mt-4 text-xs text-paper-3">No wallet? Create one with your X account and get test mUSDC. Or connect Phantom, Solflare or Backpack set to devnet.</p>
          <Link href="/create?kind=long" className="mt-5 inline-flex items-center gap-2 text-sm text-paper-2 hover:text-paper">
            <span className="rounded-[3px] border border-gold px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-gold">New</span>
            Trade markets: a posted long or short, Yes if the take profit trades before the stop
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
        <Rise delay={TIMING.featured} x={24} y={0} className="lg:col-span-5">
          <FeaturedMarket />
        </Rise>
      </section>

      <Rise delay={TIMING.stats}>
        <LandingStats />
      </Rise>

      <Rise delay={TIMING.ticker}>
        <TradeTicker className="mt-4" />
      </Rise>

      <LiveFloor />

      <section className="py-20">
        <Reveal className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Calls on X, every day</h2>
            <p className="mt-2 max-w-xl text-sm text-paper-2">
              People post price targets all the time and rarely answer for them. Pick one and list it as a market with a
              deadline, settled by CoinGecko data. A reviewer checks every call is serious before it opens.
            </p>
          </div>
          <Link href="/create" className="text-sm text-paper-2 hover:text-paper">
            List a call →
          </Link>
        </Reveal>
        <CallsWall />
      </section>

      <section id="how" className="scroll-mt-8 border-t border-rule py-20">
        <Reveal>
          <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
          <p className="mt-2 max-w-xl text-sm text-paper-2">Our launch video, then the four steps every market goes through.</p>
        </Reveal>
        <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <Reveal className="lg:col-span-5">
          <XEmbed
            url={LAUNCH_POST}
            text="Vouchbook's beta is live on Solana devnet. Create markets on creators' price calls, then back them or fade them."
            className="card min-h-[320px] p-3"
          />
        </Reveal>
        <ol className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:col-span-7">
          {STEPS.map(([t, d], i) => (
            <Reveal key={t} index={i + 1} className="flex">
              <li className={`card w-full border-t-2 p-5 ${STEP_TONE[i][0]}`}>
                <span className={`num text-xs ${STEP_TONE[i][1]}`}>0{i + 1}</span>
                <h3 className="mt-3 text-[15px] font-medium">{t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-paper-2">{d}</p>
              </li>
            </Reveal>
          ))}
        </ol>
        </div>
      </section>


      <section className="border-t border-rule py-16">
        <Reveal>
          <h2 className="text-2xl font-semibold tracking-tight">Why the outcome is fair</h2>
        </Reveal>
        <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-3">
          {FAIR.map(([t, d], i) => (
            <Reveal key={t} index={i + 1}>
              <h3 className="text-[15px] font-medium">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-paper-2">{d}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="limits" className="scroll-mt-20 border-t border-rule py-16">
        <details className="group">
        <summary className="flex cursor-pointer list-none items-baseline justify-between gap-4">
          <span>
            <span className="block text-2xl font-semibold tracking-tight">Where it stands</span>
            <span className="mt-2 block max-w-xl text-sm text-paper-2">Beta on devnet, changing often. What it does not do yet, and what comes next.</span>
          </span>
          <span className="label shrink-0 transition-transform group-open:rotate-45">+</span>
        </summary>
        <div className="mt-8 grid grid-cols-1 gap-10 md:grid-cols-2">
          {(
            [
              ["Limits today", LIMITS, "text-gold"],
              ["Next", NEXT, "text-back"],
            ] as const
          ).map(([title, items, tone], col) => (
            <Reveal key={title} index={col + 1}>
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
            </Reveal>
          ))}
        </div>
        </details>
      </section>

      <section className="card my-8 flex flex-col items-start justify-between gap-6 p-8 md:flex-row md:items-center">
        <div>
          <h2 className="font-serif text-3xl italic">Think they&apos;re wrong?</h2>
          <p className="mt-2 text-sm text-paper-2">Everything runs on devnet with test dollars. Nothing to lose but your record.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/markets" className="rounded-[4px] bg-paper px-5 py-3 text-sm font-semibold text-ink">
            Find a take to fade
          </Link>
          <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" className="rounded-[4px] border border-rule px-5 py-3 text-sm text-paper hover:border-paper-3">
            Join the Telegram ↗
          </a>
        </div>
      </section>
    </div>
  );
}
