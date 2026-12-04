"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useBurnerWallet } from "./pm-amm/useBurnerWallet";
import { RPC_URL } from "./chain";

type Wallet = ReturnType<typeof useBurnerWallet>;
const Ctx = createContext<Wallet | null>(null);

/** One devnet burner wallet for the whole app, funded by the pm-AMM faucet on first visit. */
export function WalletProvider({ children }: { children: ReactNode }) {
  const wallet = useBurnerWallet({ storageKey: "backtake-burner", rpc: RPC_URL });
  return <Ctx.Provider value={wallet}>{children}</Ctx.Provider>;
}

export function useWallet(): Wallet {
  const w = useContext(Ctx);
  if (!w) throw new Error("useWallet outside WalletProvider");
  return w;
}
