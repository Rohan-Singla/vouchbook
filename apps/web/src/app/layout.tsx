import type { Metadata } from "next";
import { Instrument_Serif, Inter_Tight, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { WalletProvider } from "@/lib/wallet";
import { WalletChip } from "@/components/wallet-chip";
import "./globals.css";

const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument-serif" });
const sans = Inter_Tight({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter-tight" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jetbrains-mono" });

export const metadata: Metadata = {
  title: "Back the Take",
  description: "Creators' price calls on X, turned into markets. Back the creator or fade them. Settles on CoinGecko data.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body className="min-h-dvh">
        <WalletProvider>
          <header className="border-b border-rule">
            <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
              <Link href="/" className="flex items-baseline gap-2">
                <span className="font-serif text-xl italic leading-none sm:text-2xl">Back the Take</span>
                <span className="label hidden sm:inline">devnet</span>
              </Link>
              <nav className="flex items-center gap-4 text-sm text-paper-2 sm:gap-6">
                <Link href="/" className="hidden hover:text-paper sm:inline">Takes</Link>
                <Link href="/me" className="hover:text-paper">Positions</Link>
                <WalletChip />
              </nav>
            </div>
          </header>
          <main className="mx-auto max-w-6xl overflow-x-clip px-5">{children}</main>
          <footer className="mx-auto mt-24 flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-rule px-5 py-6 label">
            <span>Settlement on pm-AMM bet vaults · Solana devnet · play money</span>
            <span>Data by CoinGecko API</span>
          </footer>
        </WalletProvider>
      </body>
    </html>
  );
}
