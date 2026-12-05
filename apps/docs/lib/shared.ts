import { createGetUrl } from 'fumadocs-core/source';

export const appName = 'Vouchbook';
export const docsRoute = '/docs';
export const docsImageRoute = '/og/docs';
/** Where the app itself runs, for "Open the app" links. */
export const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

export const gitConfig = {
  user: 'Rohan-Singla',
  repo: 'backtaker',
  branch: 'master',
};

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
  const segments = [...page.slugs, 'image.png'];

  return { segments, url: getImageUrl(segments, page.locale) };
}
