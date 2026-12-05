"use client";
import { createContext, useCallback, useContext, type ReactNode } from "react";
import { PrivyProvider, useIdentityToken, useLogin, useLogout, usePrivy } from "@privy-io/react-auth";
import { EmbeddedWalletBridge } from "./embedded-wallet";

const APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID;

export interface XLogin {
  /** False when Privy is not configured: the app works without it, just with no X login. */
  enabled: boolean;
  ready: boolean;
  /** The logged-in X handle. */
  handle: string | null;
  avatar: string | null;
  /** Identity token to send as the `privy-id-token` header. */
  /** X's numeric user id: stable when the handle changes. */
  xId: string | null;
  /**
   * Headers that prove the X sign-in to the API, read fresh for each request: getAccessToken
   * refreshes an expired token (a tab left for an hour), which a stored copy would not.
   */
  authHeaders: () => Promise<Record<string, string>>;
  login: () => void;
  logout: () => void;
}

const OFF: XLogin = { enabled: false, ready: true, handle: null, avatar: null, xId: null, authHeaders: async () => ({}), login: () => {}, logout: () => {} };
const Ctx = createContext<XLogin>(OFF);

/**
 * X login through Privy. Logging in also gives the user a Privy embedded Solana wallet (see
 * embedded-wallet.tsx), which is the app's default trading wallet when no browser wallet is connected.
 */
export function XLoginProvider({ children }: { children: ReactNode }) {
  if (!APP_ID) return <>{children}</>;
  return (
    <PrivyProvider
      appId={APP_ID}
      config={{
        loginMethods: ["twitter"],
        appearance: { theme: "dark", accentColor: "#c6f24e" },
        embeddedWallets: {
          ethereum: { createOnLogin: "off" },
          solana: { createOnLogin: "users-without-wallets" },
          // Devnet play money: trades and background claims sign without a confirmation modal, as
          // the old in-browser wallet did. This also means Privy needs no Solana RPC config.
          showWalletUIs: false,
        },
      }}
    >
      <Inner>{children}</Inner>
    </PrivyProvider>
  );
}

function Inner({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, getAccessToken } = usePrivy();
  const { identityToken } = useIdentityToken();
  const authHeaders = useCallback(async () => {
    if (!authenticated) return {};
    // Not Authorization: that header carries the admin review token.
    const h: Record<string, string> = {};
    if (identityToken) h["privy-id-token"] = identityToken;
    const access = await getAccessToken().catch(() => null);
    if (access) h["privy-access-token"] = access;
    return h;
  }, [authenticated, identityToken, getAccessToken]);
  const { login } = useLogin();
  const { logout } = useLogout();
  const x = authenticated ? user?.twitter : undefined;
  return (
    <Ctx.Provider
      value={{
        enabled: true,
        ready,
        handle: x?.username ?? null,
        avatar: x?.profilePictureUrl?.replace("_normal.", "_bigger.") ?? null,
        xId: x?.subject ?? null,
        authHeaders,
        login: () => login(),
        logout: () => void logout(),
      }}
    >
      <EmbeddedWalletBridge>{children}</EmbeddedWalletBridge>
    </Ctx.Provider>
  );
}

export const useXLogin = () => useContext(Ctx);
