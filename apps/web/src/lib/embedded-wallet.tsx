"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useCreateWallet, useExportWallet, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";

/**
 * The logged-in user's Privy embedded Solana wallet. Privy holds the key (in its own iframe, on its
 * own domain), so the app never sees or stores a secret: it hands Privy serialized transactions and
 * gets them back signed.
 */
export interface EmbeddedWallet {
  /** Base58 address, once the user is logged in and the wallet exists. */
  address: string | null;
  /** Logged in, but the wallet is still being created or connected. */
  pending: boolean;
  error: string | null;
  /** Signs a serialized transaction (legacy or versioned) and returns it serialized. */
  signTransaction: (tx: Uint8Array) => Promise<Uint8Array>;
  /** Opens Privy's export modal, where the user can copy the key. The app never sees it. */
  exportKey: () => Promise<void>;
}

const Ctx = createContext<EmbeddedWallet | null>(null);

/** Null when Privy is not configured or nobody is logged in. */
export const useEmbeddedWallet = () => useContext(Ctx);

/** Must sit inside PrivyProvider. */
export function EmbeddedWalletBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, user } = usePrivy();
  const { wallets } = useWallets();
  const { createWallet } = useCreateWallet();
  const { signTransaction: privySign } = useSignTransaction();
  const { exportWallet } = useExportWallet();
  const [error, setError] = useState<string | null>(null);

  const address = useMemo(() => {
    if (!authenticated || !user) return null;
    const account = user.linkedAccounts.find(
      (a) => a.type === "wallet" && a.chainType === "solana" && (a.walletClientType === "privy" || a.walletClientType === "privy-v2"),
    );
    return account && "address" in account ? account.address : null;
  }, [authenticated, user]);
  const connected = address ? (wallets.find((w) => w.address === address) ?? null) : null;

  // createOnLogin covers fresh logins. A session that was already logged in before embedded wallets
  // were switched on never logs in again, so create the wallet here too. Wait a moment first so this
  // does not race Privy's own create-on-login.
  const tried = useRef(false);
  useEffect(() => {
    if (!ready || !authenticated || address || tried.current) return;
    const t = setTimeout(() => {
      tried.current = true;
      createWallet().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, 3_000);
    return () => clearTimeout(t);
  }, [ready, authenticated, address, createWallet]);
  useEffect(() => {
    if (!authenticated) {
      tried.current = false;
      setError(null);
    }
  }, [authenticated]);

  // Read through refs so the signer keeps one identity (the pm-AMM client is built on it).
  const latest = useRef({ connected, privySign });
  latest.current = { connected, privySign };
  const signTransaction = useCallback(async (tx: Uint8Array) => {
    const { connected, privySign } = latest.current;
    if (!connected) throw new Error("Your wallet is not connected yet");
    const { signedTransaction } = await privySign({ transaction: tx, wallet: connected, chain: "solana:devnet" });
    return signedTransaction;
  }, []);
  const exportKey = useCallback(async () => {
    if (address) await exportWallet({ address });
  }, [address, exportWallet]);

  const value = useMemo<EmbeddedWallet | null>(
    () =>
      authenticated
        ? { address: connected ? address : null, pending: !connected && !error, error: connected ? null : error, signTransaction, exportKey }
        : null,
    [authenticated, connected, address, error, signTransaction, exportKey],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
