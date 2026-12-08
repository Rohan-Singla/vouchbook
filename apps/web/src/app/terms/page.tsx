import { TELEGRAM_URL } from "@backtake/shared";
import Link from "next/link";
import { TERMS_VERSION } from "@/lib/terms";

export const metadata = { title: "Terms of Use and Privacy · Vouchbook" };

const SECTIONS: [string, string, React.ReactNode][] = [
  [
    "what",
    "What Vouchbook is",
    <>
      <p>
        Vouchbook is an experimental beta. It turns public price calls posted on X into prediction markets on the Solana devnet. It is a
        hackathon project built by Cadmus Labs, it has not been audited, and it changes often. Markets, balances and history may be reset or removed.
      </p>
    </>,
  ],
  [
    "money",
    "Play money only",
    <>
      <p>
        Everything runs on Solana devnet. mUSDC and devnet SOL are test tokens with no value: they cannot be bought, sold, withdrawn to
        a bank or exchanged for anything of value, and winning them is not a prize. We will never ask you to pay, deposit real funds or
        send a seed phrase. Anyone offering to sell you mUSDC, or asking for real money to use Vouchbook, is not us.
      </p>
    </>,
  ],
  [
    "advice",
    "Not financial advice, not an endorsement",
    <>
      <p>
        Nothing on Vouchbook is financial, investment or legal advice. Market odds are what other people traded, not a forecast by us.
        A market about someone&apos;s call is not an endorsement of that person or that token.
      </p>
      <p>
        Anyone signed in with X can list a public post as a market, so the person who made a call has usually not listed it and is not
        affiliated with Vouchbook. A market shows &quot;confirmed by the creator&quot; only when the post&apos;s author listed it while
        signed in with their own X account; otherwise it shows who listed it. Posts belong to their authors and are shown through
        X&apos;s public embeds; we keep a snapshot so a market still makes sense if the post is deleted.
      </p>
    </>,
  ],
  [
    "wallet",
    "Your wallet and transactions",
    <>
      <p>
        You can connect your own wallet (Phantom, Solflare, Backpack) or create one by signing in with X, in which case the key is held
        by Privy, not by us or your browser. You are responsible for your wallet and anything you sign. Transactions on Solana are public
        and cannot be reversed by us.
      </p>
    </>,
  ],
  [
    "markets",
    "How markets work and resolve",
    <>
      <p>
        Each market&apos;s terms (token, price source, line, deadline and rule) are written on chain before anyone trades and cannot
        change. Trading runs on pm-AMM, an open-source program we do not operate, and the market registry runs on our own program. At
        the deadline, a disclosed resolver key reads CoinGecko data and records the price and the evidence on chain; the program decides
        Yes or No from that price. If no usable price exists, the market is voided and pre-market orders are refunded as described on
        each market page. Shares bought on a live market get nothing from a void.
      </p>
      <p>
        Software can have bugs, data sources can be wrong or unavailable, and devnet can be slow or reset. Any of these can change or
        void an outcome. The <Link href="/#limits" className="underline underline-offset-2">known limits</Link> are listed on the home page.
        The creator fee is shown on devnet and is not paid out.
      </p>
    </>,
  ],
  [
    "use",
    "Listing and acceptable use",
    <>
      <p>
        Only list public posts that really make a price call, and set terms that match what the post says. Do not list posts to harass
        or mislead, abuse the test faucet, run bots against the site, exploit bugs, or try to break or overload the service. We review
        listings and may reject, hide or remove markets, comments or accounts, or limit access, at our discretion.
      </p>
    </>,
  ],
  [
    "warranty",
    "No warranty",
    <>
      <p>
        Vouchbook is provided as is, without warranties of any kind. To the fullest extent the law allows, we are not liable for any loss
        or damage from using it, from outages, bugs, data errors, or from anything you do with your wallet. We may change or stop the
        service at any time.
      </p>
    </>,
  ],
  [
    "privacy",
    "Privacy",
    <>
      <p>What we keep, and why:</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>
          <b>X sign-in</b> (through Privy): your Privy user id, X handle and X user id, to show who listed a market or wrote a comment.
        </li>
        <li>
          <b>Wallet addresses</b> you connect or create, and your watchlist and display preferences.
        </li>
        <li>
          <b>What you submit</b>: market requests (with a snapshot of the post), comments, and feedback with any contact details you add.
        </li>
        <li>
          <b>Network address</b>: used briefly for rate limits, and stored only as a hash for the test-token faucet.
        </li>
      </ul>
      <p>
        Trades, positions and balances are on the public Solana devnet for anyone to see. We use no advertising or analytics trackers
        and do not sell data. Some settings are kept only in your browser. Services we rely on: Privy (sign-in and created wallets), X
        (public post embeds), CoinGecko (prices), Solana RPC providers, Vercel and Cloudflare (hosting). To have your account data
        deleted, ask through <Link href="/feedback" className="underline underline-offset-2">Feedback</Link>; on-chain data cannot be
        deleted.
      </p>
    </>,
  ],
  [
    "changes",
    "Changes and contact",
    <>
      <p>
        We may update these terms; the date below changes when we do, and you will be asked to agree again before your next trade. Reach
        us through <Link href="/feedback" className="underline underline-offset-2">Feedback</Link>,{" "}
        <a href="https://x.com/vouchbook" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          @vouchbook on X
        </a>
        , our{" "}
        <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">
          Telegram group
        </a>
        , or{" "}
        <a href="https://x.com/rohanbuilds" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          @rohanbuilds on X
        </a>
        .
      </p>
    </>,
  ],
];

export default function TermsPage() {
  return (
    <div className="max-w-2xl py-10">
      <p className="label">Beta · Solana devnet · play money</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Terms of Use and Privacy</h1>
      <p className="num mt-2 text-xs text-paper-3">Last updated {TERMS_VERSION}</p>
      <p className="mt-6 text-[15px] leading-relaxed text-paper-2">
        Using Vouchbook means you agree to these terms. The short version: it is a beta on devnet, every token is test money with no value,
        nothing here is advice, and markets about a creator&apos;s call are usually listed by someone else, not the creator.
      </p>
      <nav className="mt-6 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {SECTIONS.map(([id, title]) => (
          <a key={id} href={`#${id}`} className="text-paper-3 hover:text-paper">
            {title}
          </a>
        ))}
      </nav>
      {SECTIONS.map(([id, title, body], i) => (
        <section key={id} id={id} className="mt-10 scroll-mt-20 border-t border-rule pt-6">
          <h2 className="text-lg font-semibold tracking-tight">
            <span className="num mr-2 text-sm text-paper-3">{String(i + 1).padStart(2, "0")}</span>
            {title}
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-paper-2">{body}</div>
        </section>
      ))}
    </div>
  );
}
