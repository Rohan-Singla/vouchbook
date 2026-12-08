"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { shortAddr } from "@/lib/format";
import { useTraderNames } from "@/lib/trader-names";

/**
 * A trader as people see them: their X handle (with avatar) when they opted in, else the short
 * wallet address. "You" for the viewer's own wallet when `me` is given.
 */
export function TraderLabel({ wallet, me, avatar = true }: { wallet: string; me?: string | null; avatar?: boolean }) {
  const name = useTraderNames()[wallet];
  if (me && wallet === me && !name) return <>You</>;
  if (!name) return <span className="num">{shortAddr(wallet)}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 align-middle" title={wallet}>
      {avatar && name.avatar && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={name.avatar} alt="" width={16} height={16} className="h-4 w-4 rounded-full" />
      )}
      <span>@{name.handle}</span>
      {me && wallet === me && <span className="label text-back">you</span>}
    </span>
  );
}

/** Links to the trader's page: by handle when they show one, else by wallet. */
export function TraderLink({ wallet, className, children }: { wallet: string; className?: string; children: ReactNode }) {
  const name = useTraderNames()[wallet];
  return (
    <Link href={`/trader/${name ? `@${name.handle}` : wallet}`} className={className}>
      {children}
    </Link>
  );
}
