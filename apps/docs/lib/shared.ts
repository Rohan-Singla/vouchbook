import { createGetUrl } from 'fumadocs-core/source';

export const appName = 'Vouchbook';
export const docsRoute = '/docs';
export const docsImageRoute = '/og/docs';
/** Where the app itself runs, for "Open the app" links. Set NEXT_PUBLIC_APP_URL when it moves. */
export const appUrl =
  process.env.NEXT_PUBLIC_APP_URL ??
  (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : 'https://backtaker.vercel.app');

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
