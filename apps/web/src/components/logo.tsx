import { useId } from "react";

/** The V body and the swoosh cut out of its right arm, in the source artwork's 1254px coordinates. */
export const V_PATH = "M307 384 L472 384 L638 695 L777 384 L950 384 L713 838 L548 838 Z";
export const V_CUT =
  "M683 568 C725 512 790 488 850 463 C895 444 920 418 934 394 L878 497 C872 503 860 507 845 512 C780 533 668 572 638 695 Z";

/** Vouchbook mark: a V whose right arm carries a check-like swoosh. Drawn in the current text colour. */
export function LogoMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  const id = useId();
  return (
    <svg width={size} height={size * (484 / 664)} viewBox="296 368 664 484" aria-hidden className={className}>
      <mask id={id}>
        <rect x="0" y="0" width="1254" height="1254" fill="#fff" />
        <path d={V_CUT} fill="#000" />
      </mask>
      <path d={V_PATH} mask={`url(#${id})`} fill="currentColor" stroke="currentColor" strokeWidth="10" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2 text-paper">
      <LogoMark size={24} />
      <span className="text-[17px] font-semibold tracking-tight">Vouchbook</span>
    </span>
  );
}
