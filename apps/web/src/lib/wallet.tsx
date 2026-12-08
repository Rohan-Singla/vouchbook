"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnchorProvider } from "@anchor-lang/core";
import { ConnectionProvider, WalletProvider as AdapterProvider, useConnection, useWallet as useAdapter } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction, VersionedTransaction, type Connection } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { announceReceived } from "./notes";
import { DEVNET, ensureFunded, faucetFund, getBalances, LOW, sponsorSol, type Balances, type FundResult } from "./pm-amm/devnet";
import { useEmbeddedWallet } from "./embedded-wallet";
import { useXLogin } from "./x-login";
import { RPC_URL, WS_URL } from "./chain";

/** Where the old in-browser wallet kept its secret key. Only ever removed now, never read. */
const LEGACY_BURNER_KEY = "backtake-burner";

/** "none": logged out with no browser wallet connected, so there is nothing to trade with. */
export type WalletStatus = "none" | "loading" | "funding" | "ready" | "error";

export interface Wallet {
  /**
   * "browser" when a wallet extension (Phantom, Solflare, Backpack) is connected, else "embedded"
   * for the Privy wallet that comes with X login, else null.
   */
  kind: "embedded" | "browser" | null;
  publicKey: PublicKey | null;
  /** Signing pm-AMM client for the active wallet. */
  client: PmAmmClient | null;
  connection: Connection;
  balances: Balances | null;
  status: WalletStatus;
  error: string | null;
  /** Re-read balances (call after a trade). */
  refresh: () => Promise<void>;
  /** Name of the connected browser wallet. */
  walletName: string | null;
  /** Browser wallets found through Wallet Standard. */
  available: { name: string; icon: string }[];
  connect: (name: string) => Promise<void>;
  disconnect: () => Promise<void>;
  /** Faucet mUSDC plus fee SOL for the active wallet. Returns the reason on failure, null on success. */
  fund: () => Promise<string | null>;
  /** True when X login (and with it the embedded wallet) is available. */
  canLogin: boolean;
  login: () => void;
  /** Opens Privy's key export for the embedded wallet. */
  exportKey: () => Promise<void>;
}

const Ctx = createContext<Wallet | null>(null);

/**
 * Connection errors from browser wallets (a rejected popup, a locked wallet). select() returns at
 * once and the adapter connects afterwards, so its errors only arrive here.
 */
const walletErrors = new Set<(e: Error) => void>();
export function onWalletError(f: (e: Error) => void) {
  walletErrors.add(f);
  return () => {
    walletErrors.delete(f);
  };
}

/**
 * One wallet for the whole app. A connected browser wallet wins; otherwise the Privy embedded
 * wallet of the logged-in X user, funded with test money on first use. Logged out with no browser
 * wallet, there is no wallet and the UI offers to log in.
 */
export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed", wsEndpoint: WS_URL }}>
      {/* Empty list: Wallet Standard wallets register themselves. */}
      <AdapterProvider wallets={[]} autoConnect localStorageKey="vouch-wallet" onError={(e) => {
        console.error(e);
        walletErrors.forEach((f) => f(e));
      }}>
        <Inner>{children}</Inner>
      </AdapterProvider>
    </ConnectionProvider>
  );
}

/** Anchor wallet interface over Privy: transactions go out serialized and come back signed. */
function embeddedAnchorWallet(publicKey: PublicKey, sign: (tx: Uint8Array) => Promise<Uint8Array>) {
  const signTransaction = async <T extends Transaction | VersionedTransaction>(tx: T): Promise<T> => {
    if (tx instanceof VersionedTransaction) return VersionedTransaction.deserialize(await sign(tx.serialize())) as T;
    // Anchor may already have added partial signatures: keep them, and let the wallet add its own.
    const bytes = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
    return Transaction.from(await sign(bytes)) as T;
  };
  return {
    publicKey,
    signTransaction,
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => {
      const out: T[] = [];
      for (const tx of txs) out.push(await signTransaction(tx));
      return out;
    },
  };
}

function Inner({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const ext = useAdapter();
  const embedded = useEmbeddedWallet();
  const x = useXLogin();

  // Earlier versions kept a secret key in localStorage. Do not leave it lying around.
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_BURNER_KEY);
    } catch {
      // storage blocked: nothing to clean
    }
  }, []);

  const browserKey = ext.connected && ext.publicKey && ext.signTransaction && ext.signAllTransactions ? ext.publicKey : null;
  const embeddedAddress = embedded?.address ?? null;
  const embeddedKey = useMemo(() => (embeddedAddress ? new PublicKey(embeddedAddress) : null), [embeddedAddress]);
  const kind: Wallet["kind"] = browserKey ? "browser" : embeddedKey ? "embedded" : null;
  const publicKey = browserKey ?? embeddedKey;
  const keyStr = publicKey?.toBase58() ?? null;
  const signEmbedded = embedded?.signTransaction;

  const client = useMemo(() => {
    let wallet;
    if (kind === "browser" && browserKey && ext.signTransaction && ext.signAllTransactions) {
      wallet = {
        publicKey: browserKey,
        signTransaction: ext.signTransaction as <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>,
        signAllTransactions: ext.signAllTransactions as <T extends Transaction | VersionedTransaction>(txs: T[]) => Promise<T[]>,
      };
    } else if (kind === "embedded" && embeddedKey && signEmbedded) {
      wallet = embeddedAnchorWallet(embeddedKey, signEmbedded);
    } else return null;
    const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, DEVNET.programId, DEVNET.usdcMint);
  }, [kind, keyStr, connection, signEmbedded]); // eslint-disable-line react-hooks/exhaustive-deps

  const [balances, setBalances] = useState<Balances | null>(null);
  const [account, setAccount] = useState<{ status: "funding" | "ready" | "error"; error: string | null }>({ status: "ready", error: null });
  // The key the latest read is for: a read for an account the user has since switched away from
  // must not land on top of the new account's balances.
  const currentKey = useRef<string | null>(null);
  currentKey.current = keyStr;

  const refresh = useCallback(async () => {
    if (!publicKey || !keyStr) return;
    const b = await getBalances(connection, publicKey);
    if (currentKey.current === keyStr) setBalances(b);
  }, [keyStr, connection]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setBalances(null);
    if (!publicKey || !keyStr) return;
    let cancelled = false;
    // Any wallet is funded on first use (and whenever it runs low), so a new user can trade right
    // after connecting. Browser wallets too: judges and new users connect Phantom, see 0 mUSDC and
    // stop there otherwise. The faucet sends to the address, so nothing asks the wallet to sign.
    setAccount({ status: "funding", error: null });
    // A top-up that fails leaves the wallet usable: it stays "ready" with the reason in `error`, and
    // the slip offers a retry. Only a wallet whose balances cannot be read at all is "error".
    ensureFunded(connection, publicKey)
      .then(({ balances, fund, received }) => {
        if (cancelled) return;
        setBalances(balances);
        announceReceived(keyStr, received);
        const empty = balances.sol < LOW.sol || balances.usdc < LOW.usdc;
        setAccount({ status: "ready", error: fund && !fund.funded && empty ? fund.reason : null });
      })
      .catch(async (e: unknown) => {
        const reason = e instanceof Error ? e.message : String(e);
        const b = await getBalances(connection, publicKey).catch(() => null);
        if (cancelled) return;
        if (b) setBalances(b);
        setAccount(b ? { status: "ready", error: reason } : { status: "error", error: reason });
      });
    return () => {
      cancelled = true;
    };
  }, [keyStr, kind, connection]); // eslint-disable-line react-hooks/exhaustive-deps

  const fund = useCallback(async () => {
    if (!publicKey) return "no wallet connected";
    // The faucet only when mUSDC is short: a wallet missing just fee SOL would spend its hourly
    // faucet claim for nothing and hear the faucet's refusal instead of the sponsor's answer.
    const start = await getBalances(connection, publicKey).catch(() => null);
    const faucet: FundResult | null = !start || start.usdc < LOW.usdc ? await faucetFund(connection, publicKey) : null;
    // Fee SOL only when the wallet is short of it: every sponsor call spends one of the network's
    // hourly grants, and its "topped up recently" refusal is noise when the wallet has SOL anyway.
    const mid = await getBalances(connection, publicKey).catch(() => null);
    const sol = mid && mid.sol < LOW.sol ? await sponsorSol(publicKey) : null;
    const b = await getBalances(connection, publicKey).catch(() => mid);
    if (b && currentKey.current === keyStr) {
      setBalances(b);
      if (start && keyStr) announceReceived(keyStr, b.usdc - start.usdc);
      // A manual top-up that worked clears an earlier "could not fund" state.
      if (b.sol >= LOW.sol && b.usdc >= LOW.usdc) setAccount({ status: "ready", error: null });
    }
    if (faucet && !faucet.funded) return faucet.reason;
    return b && b.sol < LOW.sol ? (sol ?? "no SOL for fees yet") : null;
  }, [keyStr, connection, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const exportKey = useCallback(async () => {
    await embedded?.exportKey();
  }, [embedded]);

  let status: WalletStatus;
  let error: string | null = null;
  if (kind) {
    status = account.status;
    error = account.error;
  } else if (embedded?.error) {
    status = "error";
    error = embedded.error;
  } else if (ext.connecting || embedded?.pending || (x.enabled && !x.ready)) {
    status = "loading";
  } else {
    status = "none";
  }

  const value: Wallet = {
    kind,
    publicKey,
    client,
    connection,
    balances,
    status,
    error,
    refresh,
    walletName: kind === "browser" ? (ext.wallet?.adapter.name ?? null) : null,
    available,
    connect,
    disconnect: ext.disconnect,
    fund,
    canLogin: x.enabled,
    login: x.login,
    exportKey,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): Wallet {
  const w = useContext(Ctx);
  if (!w) throw new Error("useWallet outside WalletProvider");
  return w;
}
