// Response shapes shared by services/api and apps/web.

export interface Major {
  id: string;
  symbol: string;
  name: string;
  image: string;
  priceUsd: number;
  change24h: number | null;
  marketCap: number;
  /** Hourly prices over the last 7 days. */
  spark: number[];
}

export interface Article {
  title: string;
  url: string;
  image: string | null;
  author: string;
  postedAt: string;
  type: "news" | "guide";
  source: string;
  coins: string[];
}
