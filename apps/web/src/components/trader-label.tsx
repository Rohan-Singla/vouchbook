"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { HOUSE_WALLET } from "@backtake/shared";
import { shortAddr } from "@/lib/format";
import { useTraderNames } from "@/lib/trader-names";

/**
 * A trader as people see them: their X handle (with avatar) when they opted in, else the short
 * wallet address. "You" for the viewer's own wallet when `me` is given.
 */
export function TraderLabel({ wallet, me, avatar = true }: { wallet: string; me?: string | null; avatar?: boolean }) {
  const name = useTraderNames()[wallet];
  if (wallet === HOUSE_WALLET) return <span title="Vouchbook's house wallet: seeds both sides so a market can open">House</span>;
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

/** Warm tones for wallets with no X photo, so the same wallet always gets the same chip. */
const CHIP = ["#c6f24e", "#ff6b4a", "#f5b642", "#7cb4ff", "#e7a8ff", "#ede6da"];

/** The trader's X photo when they show their handle, else a coloured chip with two letters of the address. */
export function TraderAvatar({ wallet, size = 28 }: { wallet: string; size?: number }) {
  const name = useTraderNames()[wallet];
  if (wallet === HOUSE_WALLET)
    return (
      <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-ink-3 text-[10px] font-semibold text-paper-2" style={{ width: size, height: size }}>
        VB
      </span>
    );
  if (name?.avatar)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={name.avatar} alt="" width={size} height={size} className="shrink-0 rounded-full" style={{ width: size, height: size }} />;
  let h = 0;
  for (const c of wallet) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden
      className="num grid shrink-0 place-items-center rounded-full text-[10px] font-semibold text-on-accent"
      style={{ width: size, height: size, background: CHIP[h % CHIP.length] }}
    >
      {name ? name.handle.slice(0, 2).toUpperCase() : wallet.slice(0, 2)}
    </span>
  );
}
