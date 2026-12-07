"use client";
import { useEffect, useState } from "react";
import { useXLogin, type XLogin } from "./x-login";

export const REVIEW_TOKEN_KEY = "vouchbook-review-token";

/** Request headers that prove admin access: the review token and/or the X sign-in. */
export async function adminHeaders(x: Pick<XLogin, "authHeaders">): Promise<Record<string, string>> {
  const h: Record<string, string> = await x.authHeaders();
  try {
    const token = localStorage.getItem(REVIEW_TOKEN_KEY);
    if (token) h.authorization = `Bearer ${token}`;
  } catch {}
  return h;
}

/** True for an allowlisted X login or a browser holding the review token. */
export function useIsAdmin(): boolean {
  const { authHeaders } = useXLogin();
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let live = true;
    adminHeaders({ authHeaders })
      .then((headers) =>
        Object.keys(headers).length
          ? fetch("/api/admin/me", { headers }).then(async (r) => ({ ok: r.ok, ...(await r.json()) }))
          : { ok: false, admin: false },
      )
      .then((b) => {
        if (!live) return;
        setAdmin(!!b.admin);
        // Only a clean answer says the token is wrong; a 429 or 500 says nothing about it.
        if (!b.ok) return;
        // A stored token the API rejects is stale (rotated, or never right): drop it, or every page
        // view keeps counting as a failed guess and locks this address out.
        try {
          if (!b.admin && localStorage.getItem(REVIEW_TOKEN_KEY)) localStorage.removeItem(REVIEW_TOKEN_KEY);
        } catch {}
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [authHeaders]);
  return admin;
}
