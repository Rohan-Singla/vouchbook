import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { appName, appUrl, gitConfig } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="flex items-center gap-2">
          <LogoMark />
          <span className="font-serif text-xl italic tracking-tight">{appName}</span>
        </span>
      ),
    },
    links: [
      { text: 'Open the app', url: appUrl, external: true },
      { text: 'pm-AMM', url: 'https://github.com/sparkfun-labs/pm-amm', external: true },
      { text: '@vouchbook on X', url: 'https://x.com/vouchbook', external: true },
      { text: 'Telegram group', url: 'https://t.me/+LdAnu-z5NrRkZjJl', external: true },
    ],
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
    // The product is dark only (brand.md), so the docs are too.
    themeSwitch: { enabled: false },
  };
}

/** The Vouchbook V, same artwork as apps/web/src/components/logo.tsx (no mask id clash: one per page). */
function LogoMark() {
  return (
    <svg width={22} height={16} viewBox="296 368 664 484" aria-hidden>
      <mask id="vouch-logo-cut">
        <rect width="1254" height="1254" fill="#fff" />
        <path
          d="M683 568 C725 512 790 488 850 463 C895 444 920 418 934 394 L878 497 C872 503 860 507 845 512 C780 533 668 572 638 695 Z"
          fill="#000"
        />
      </mask>
      <path
        d="M307 384 L472 384 L638 695 L777 384 L950 384 L713 838 L548 838 Z"
        mask="url(#vouch-logo-cut)"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="10"
        strokeLinejoin="round"
      />
    </svg>
  );
}
