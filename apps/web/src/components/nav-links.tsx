"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useXLogin } from "@/lib/x-login";

const LINKS = [
  ["/markets", "Markets"],
  ["/portfolio", "Portfolio"],
  ["/leaderboard", "Leaderboard"],
  ["/create", "Create market"],
] as const;

/** Shows the Admin link only to an allowlisted X login or a browser holding the review token. */
function useIsAdmin(): boolean {
  const { idToken } = useXLogin();
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let token: string | null = null;
    try {
      token = localStorage.getItem("vouchbook-review-token");
    } catch {}
    if (!idToken && !token) return setAdmin(false);
    const headers: Record<string, string> = {};
    if (idToken) headers["privy-id-token"] = idToken;
    if (token) headers.authorization = `Bearer ${token}`;
    let live = true;
    fetch("/api/admin/me", { headers })
      .then((r) => r.json())
      .then((b) => live && setAdmin(!!b.admin))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [idToken]);
  return admin;
}

export function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const path = usePathname();
  const admin = useIsAdmin();
  const links: (readonly [string, string])[] = admin ? [...LINKS, ["/admin", "Admin"]] : [...LINKS];
  return (
    <nav className={mobile ? "mx-auto flex max-w-6xl gap-5 overflow-x-auto whitespace-nowrap px-5 py-2.5 text-[15px] font-medium" : "hidden items-center gap-7 text-[15px] font-medium md:flex"}>
      {links.map(([href, label]) => {
        const on = path === href || (href === "/markets" && path.startsWith("/take"));
        return (
          <Link key={href} href={href} className={on ? "text-paper" : href === "/admin" ? "text-gold hover:text-paper" : "text-paper-2 hover:text-paper"}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
