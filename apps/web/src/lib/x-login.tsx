"use client";
import { createContext, useContext, type ReactNode } from "react";
import { PrivyProvider, useIdentityToken, useLogin, useLogout, usePrivy } from "@privy-io/react-auth";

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
  login: () => void;
  logout: () => void;
}

const OFF: XLogin = { enabled: false, ready: true, handle: null, avatar: null, idToken: null, login: () => {}, logout: () => {} };
const Ctx = createContext<XLogin>(OFF);

/** X login through Privy. Login only: no Privy wallets, trading keeps using the app's wallet. */
export function XLoginProvider({ children }: { children: ReactNode }) {
  if (!APP_ID) return <>{children}</>;
  return (
    <PrivyProvider
      appId={APP_ID}
      config={{
        loginMethods: ["twitter"],
        appearance: { theme: "dark", accentColor: "#c6f24e" },
        embeddedWallets: { ethereum: { createOnLogin: "off" }, solana: { createOnLogin: "off" } },
      }}
    >
      <Inner>{children}</Inner>
    </PrivyProvider>
  );
}

function Inner({ children }: { children: ReactNode }) {
  const { ready, authenticated, user } = usePrivy();
  const { identityToken } = useIdentityToken();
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
        login: () => login(),
        logout: () => void logout(),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useXLogin = () => useContext(Ctx);
