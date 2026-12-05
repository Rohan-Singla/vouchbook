"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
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
  idToken: string | null;
  /** Privy access token, present whenever signed in (the identity token needs a dashboard setting). */
  accessToken: string | null;
  login: () => void;
  logout: () => void;
}

const OFF: XLogin = { enabled: false, ready: true, handle: null, avatar: null, idToken: null, accessToken: null, login: () => {}, logout: () => {} };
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
  // Access tokens last an hour; getAccessToken refreshes them, so re-read well before that.
  const [accessToken, setAccessToken] = useState<string | null>(null);
  useEffect(() => {
    if (!authenticated) {
      setAccessToken(null);
      return;
    }
    let live = true;
    const read = () => getAccessToken().then((t) => live && setAccessToken(t), () => {});
    read();
    const t = setInterval(read, 20 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [authenticated]); // eslint-disable-line react-hooks/exhaustive-deps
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
        idToken: authenticated ? identityToken : null,
        accessToken: authenticated ? accessToken : null,
        login: () => login(),
        logout: () => void logout(),
      }}
    >
      <EmbeddedWalletBridge>{children}</EmbeddedWalletBridge>
    </Ctx.Provider>
  );
}

export const useXLogin = () => useContext(Ctx);

/** Headers that prove the X sign-in to the API: the identity token if Privy issued one, and the access token. */
export function xAuthHeaders(x: Pick<XLogin, "idToken" | "accessToken">): Record<string, string> {
  const h: Record<string, string> = {};
  if (x.idToken) h["privy-id-token"] = x.idToken;
  // Not Authorization: that header carries the admin review token.
  if (x.accessToken) h["privy-access-token"] = x.accessToken;
  return h;
}
