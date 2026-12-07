"use client";
import Link from "next/link";

/** The one-time agreement shown above the first trade in a browser. */
export function TermsCheck({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-[4px] border border-rule bg-ink px-3 py-2.5 text-xs leading-relaxed text-paper-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-3.5 shrink-0 accent-[var(--color-back)]" />
      <span>
        I agree to the{" "}
        <Link href="/terms" target="_blank" className="text-paper underline underline-offset-2">
          Terms of Use
        </Link>
        . I understand Vouchbook is a beta on Solana devnet, mUSDC is test money with no value, and nothing here is financial advice.
      </span>
    </label>
  );
}
