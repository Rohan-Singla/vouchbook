"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/markets", "Markets"],
  ["/portfolio", "Portfolio"],
  ["/leaderboard", "Leaderboard"],
  ["/create", "Create market"],
] as const;

export function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const path = usePathname();
  return (
    <nav className={mobile ? "mx-auto flex max-w-6xl gap-5 overflow-x-auto whitespace-nowrap px-5 py-2.5 text-[15px] font-medium" : "hidden items-center gap-7 text-[15px] font-medium md:flex"}>
      {LINKS.map(([href, label]) => {
        const on = path === href || (href === "/markets" && path.startsWith("/take"));
        return (
          <Link key={href} href={href} className={on ? "text-paper" : "text-paper-2 hover:text-paper"}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
