/** Vouchbook mark: a check stroke whose short arm is the "back" accent. */
export function LogoMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={className}>
      <rect x="0.75" y="0.75" width="22.5" height="22.5" rx="3" className="fill-ink-2 stroke-rule" strokeWidth="1.5" />
      <path d="M6.5 12.5 L10.5 17" className="stroke-back" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d="M10.5 17 L17.5 6.5" className="stroke-paper" strokeWidth="2.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-tight">Vouchbook</span>
    </span>
  );
}
