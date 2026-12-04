"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/markets", "Markets"],
  ["/portfolio", "Portfolio"],
  ["/leaderboard", "Leaderboard"],
] as const;

export function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const path = usePathname();
  return (
    <nav className={mobile ? "mx-auto flex max-w-6xl gap-6 px-5 py-2.5 text-sm" : "hidden items-center gap-6 text-sm md:flex"}>
      {LINKS.map(([href, label]) => {
        const on = path === href || (href === "/markets" && path.startsWith("/take"));
        return (
          <Link key={href} href={href} className={on ? "text-paper" : "text-paper-3 hover:text-paper-2"}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
