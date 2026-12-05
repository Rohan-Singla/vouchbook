"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useIsAdmin } from "@/lib/use-admin";

/** The docs site (apps/docs) runs separately; set NEXT_PUBLIC_DOCS_URL where it is deployed. */
const DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL ?? (process.env.NODE_ENV === "development" ? "http://localhost:3001/docs" : null);

const LINKS = [
  ["/markets", "Markets"],
  ["/portfolio", "Portfolio"],
  ["/leaderboard", "Leaderboard"],
  ["/create", "Create market"],
] as const;

export function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const path = usePathname();
  const admin = useIsAdmin();
  const links: (readonly [string, string])[] = admin ? [...LINKS, ["/admin", "Admin"]] : [...LINKS];
  return (
    <nav className={mobile ? "mx-auto flex max-w-7xl gap-5 overflow-x-auto whitespace-nowrap px-5 py-2.5 text-[15px] font-medium" : "hidden items-center gap-7 text-[15px] font-medium md:flex"}>
      {links.map(([href, label]) => {
        const on = path === href || (href === "/markets" && path.startsWith("/take"));
        return (
          <Link key={href} href={href} className={on ? "text-paper" : href === "/admin" ? "text-gold hover:text-paper" : "text-paper-2 hover:text-paper"}>
            {label}
          </Link>
        );
      })}
      {DOCS_URL && (
        <a href={DOCS_URL} className="text-paper-2 hover:text-paper">
          Docs
        </a>
      )}
    </nav>
  );
}
