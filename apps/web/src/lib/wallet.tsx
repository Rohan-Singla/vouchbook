"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnchorProvider } from "@anchor-lang/core";
import { ConnectionProvider, WalletProvider as AdapterProvider, useWallet as useAdapter } from "@solana/wallet-adapter-react";
import type { Transaction, VersionedTransaction } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { useBurnerWallet } from "./pm-amm/useBurnerWallet";
import { DEVNET, fundBurner, getBalances, type Balances } from "./pm-amm/burner";
import { RPC_URL, WS_URL } from "./chain";

type Burner = ReturnType<typeof useBurnerWallet>;

export interface Wallet extends Burner {
  /** "browser" when a wallet extension (Phantom, Solflare, Backpack) is connected, else the burner. */
  kind: "burner" | "browser";
  /** Name of the connected browser wallet. */
  walletName: string | null;
  /** Browser wallets found through Wallet Standard. */
  available: { name: string; icon: string }[];
  connect: (name: string) => Promise<void>;
  disconnect: () => Promise<void>;
  /** Faucet mUSDC plus fee SOL for a connected browser wallet. */
  fundBrowser: () => Promise<string | null>;
}

const Ctx = createContext<Wallet | null>(null);

/**
 * One wallet for the whole app. A connected browser wallet wins; otherwise a devnet burner,
 * created and funded on first visit, so nobody has to install anything to try it.
 */
export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed", wsEndpoint: WS_URL }}>
      {/* Empty list: Wallet Standard wallets register themselves. */}
      <AdapterProvider wallets={[]} autoConnect localStorageKey="vouch-wallet">
        <Inner>{children}</Inner>
      </AdapterProvider>
    </ConnectionProvider>
  );
}

function Inner({ children }: { children: ReactNode }) {
  const burner = useBurnerWallet({ storageKey: "backtake-burner", rpc: RPC_URL });
  const ext = useAdapter();
  const { connection } = burner;

  const browserKey = ext.connected && ext.publicKey && ext.signTransaction && ext.signAllTransactions ? ext.publicKey : null;
  const browserClient = useMemo(() => {
    if (!browserKey || !ext.signTransaction || !ext.signAllTransactions) return null;
    const wallet = {
      publicKey: browserKey,
      signTransaction: ext.signTransaction as <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>,
      signAllTransactions: ext.signAllTransactions as <T extends Transaction | VersionedTransaction>(txs: T[]) => Promise<T[]>,
    };
    const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, DEVNET.programId, DEVNET.usdcMint);
  }, [browserKey?.toBase58(), connection]); // eslint-disable-line react-hooks/exhaustive-deps

  const [browserBalances, setBrowserBalances] = useState<Balances | null>(null);
  // The key the latest read is for: a read for an account the user has since switched away from
  // must not land on top of the new account's balances.
  const currentKey = useRef<string | null>(null);
  currentKey.current = browserKey?.toBase58() ?? null;
  const refreshBrowser = useCallback(async () => {
    if (!browserKey) return;
    const key = browserKey.toBase58();
    const b = await getBalances(connection, browserKey).catch(() => null);
    if (currentKey.current === key) setBrowserBalances(b);
  }, [browserKey?.toBase58(), connection]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setBrowserBalances(null);
    refreshBrowser();
  }, [refreshBrowser]);

  const fundBrowser = useCallback(async () => {
    if (!browserKey) return "no wallet connected";
    const fund = await fundBurner(connection, browserKey);
    const sol = await fetch("/api/fund", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: browserKey.toBase58() }),
    }).catch(() => null);
    await refreshBrowser();
    if (!fund.funded) return fund.reason;
    if (sol && !sol.ok) return ((await sol.json().catch(() => ({}))) as { error?: string }).error ?? null;
    return null;
  }, [browserKey, connection, refreshBrowser]);

  const available = useMemo(
    () => ext.wallets.filter((w) => w.readyState === "Installed").map((w) => ({ name: w.adapter.name, icon: w.adapter.icon })),
    [ext.wallets],
  );

  const connect = useCallback(
    async (name: string) => {
      ext.select(name as Parameters<typeof ext.select>[0]);
    },
    [ext],
  );

  const value: Wallet = browserKey
    ? {
        ...burner,
        kind: "browser",
        walletName: ext.wallet?.adapter.name ?? null,
        publicKey: browserKey,
        client: browserClient,
        balances: browserBalances,
        status: "ready",
        error: null,
        refresh: refreshBrowser,
        available,
        connect,
        disconnect: ext.disconnect,
        fundBrowser,
      }
    : { ...burner, kind: "burner", walletName: null, available, connect, disconnect: ext.disconnect, fundBrowser };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): Wallet {
  const w = useContext(Ctx);
  if (!w) throw new Error("useWallet outside WalletProvider");
  return w;
}
