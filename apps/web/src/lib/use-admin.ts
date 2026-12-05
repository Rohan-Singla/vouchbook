"use client";
import { useEffect, useState } from "react";
import { useXLogin, xAuthHeaders, type XLogin } from "./x-login";

export const REVIEW_TOKEN_KEY = "vouchbook-review-token";

/** Request headers that prove admin access: the review token and/or the X sign-in. */
export function adminHeaders(x: Pick<XLogin, "idToken" | "accessToken">): Record<string, string> {
  const h: Record<string, string> = xAuthHeaders(x);
  try {
    const token = localStorage.getItem(REVIEW_TOKEN_KEY);
    if (token) h.authorization = `Bearer ${token}`;
  } catch {}
  return h;
}

/** True for an allowlisted X login or a browser holding the review token. */
export function useIsAdmin(): boolean {
  const { idToken, accessToken } = useXLogin();
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    const headers = adminHeaders({ idToken, accessToken });
    if (!Object.keys(headers).length) return setAdmin(false);
    let live = true;
    fetch("/api/admin/me", { headers })
      .then((r) => r.json())
      .then((b) => live && setAdmin(!!b.admin))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [idToken, accessToken]);
  return admin;
}
