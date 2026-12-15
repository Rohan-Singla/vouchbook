/** "CoinGecko", linked as its attribution guide asks, for captions next to the data it supplied. */
export function CgLink({ api = false }: { api?: boolean }) {
  const href = `https://www.coingecko.com/${api ? "en/api/" : ""}?utm_source=vouchbook&utm_medium=referral`;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2 hover:text-paper-2">
      {api ? "CoinGecko API" : "CoinGecko"}
    </a>
  );
}
