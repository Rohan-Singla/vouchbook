import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { appName, appUrl, gitConfig } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="font-serif text-xl italic tracking-tight">{appName}</span>
      ),
    },
    links: [{ text: 'Open the app', url: appUrl, external: true }],
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
    // The product is dark only (brand.md), so the docs are too.
    themeSwitch: { enabled: false },
  };
}
