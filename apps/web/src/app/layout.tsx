import type { Metadata } from "next";
import { TELEGRAM_URL } from "@backtake/shared";
import { Suspense } from "react";
import { Instrument_Serif, Inter_Tight, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { WalletProvider } from "@/lib/wallet";
import { WalletChip } from "@/components/wallet-chip";
import { Notifications } from "@/components/notifications";
import { Search } from "@/components/search";
import { XChip } from "@/components/x-chip";
import { ConnectWalletProvider } from "@/components/connect-wallet";
import { ClaimInbox } from "@/components/claim-inbox";
import { AutoClaim } from "@/components/auto-claim";
import { XLoginProvider } from "@/lib/x-login";
import { Logo } from "@/components/logo";
import { MotionRoot } from "@/components/motion";
import { NavLinks } from "@/components/nav-links";
import { ThemeToggle, themeBootScript } from "@/components/theme-toggle";
import "./globals.css";

const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument-serif" });
const sans = Inter_Tight({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter-tight" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jetbrains-mono" });

// Every page renders client-side from live API data, so there is no static shell for Next's
// instant-navigation validation to check.
export const instant = false;

export const metadata: Metadata = {
  // Absolute base for link previews (og:image and friends) so X unfurls point at our own domain.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://vouchbook.space"),
  title: "Vouchbook",
  description: "Creators' price calls on X, turned into prediction markets. Back the creator or fade them. Resolved by CoinGecko data on Solana.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="min-h-dvh">
        <MotionRoot>
        <XLoginProvider>
        <WalletProvider>
        <ConnectWalletProvider>
          <header className="sticky top-0 z-20 border-b border-rule bg-ink/85 backdrop-blur">
            <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-5">
              <div className="flex items-center gap-8">
                <Link href="/" aria-label="Vouchbook home, beta" className="flex items-center gap-2">
                  <Logo />
                  <span
                    className="rounded-[3px] border border-back/40 px-1.5 py-px font-mono text-[10px] uppercase tracking-[0.08em] text-back"
                    title="Vouchbook is in beta: expect frequent updates"
                  >
                    Beta
                  </span>
                </Link>
                <Suspense>
                  <NavLinks />
                </Suspense>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/markets"
                  className="hidden rounded-[4px] bg-back px-3.5 py-1.5 text-sm font-semibold text-on-accent transition-colors hover:bg-back/85 sm:block"
                >
                  Start trading
                </Link>
                <Suspense>
                  <Search />
                </Suspense>
                <ThemeToggle />
                <ClaimInbox />
                <XChip />
                <Suspense>
                  <Notifications />
                </Suspense>
                <WalletChip />
              </div>
            </div>
            <div className="border-t border-rule md:hidden">
              <Suspense>
                <NavLinks mobile />
              </Suspense>
            </div>
          </header>
          <main className="mx-auto max-w-7xl overflow-x-clip px-5">
            {/* Pages read the clock and the wallet, so their content renders in the browser; the shell stays static. */}
            <Suspense>{children}</Suspense>
          </main>
          <AutoClaim />
          <footer className="mx-auto mt-24 flex max-w-7xl flex-wrap items-center justify-between gap-3 border-t border-rule px-5 py-6 label">
            <span>
              Vouchbook by Cadmus Labs · markets on{" "}
              <a href="https://github.com/sparkfun-labs/pm-amm" target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-4 hover:text-paper-2">
                pm-AMM ↗
              </a>{" "}
              · Solana devnet · play money
            </span>
            <span className="flex flex-wrap gap-x-5 gap-y-2">
              <a href="https://x.com/vouchbook" target="_blank" rel="noreferrer" className="hover:text-paper-2">
                @vouchbook on X ↗
              </a>
              <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" className="hover:text-paper-2">
                Telegram group ↗
              </a>
              <Link href="/terms" className="hover:text-paper-2">Terms &amp; privacy</Link>
              <Link href="/feedback" className="hover:text-paper-2">Feedback</Link>
              <a href="https://github.com/Rohan-Singla/backtaker" target="_blank" rel="noreferrer" className="hover:text-paper-2">
                Source ↗
              </a>
              <a href="https://x.com/rohanbuilds" target="_blank" rel="noreferrer" className="hover:text-paper-2">
                Built by @rohanbuilds ↗
              </a>
              <span>Data by CoinGecko API</span>
            </span>
          </footer>
        </ConnectWalletProvider>
        </WalletProvider>
        </XLoginProvider>
        </MotionRoot>
      </body>
    </html>
  );
}
