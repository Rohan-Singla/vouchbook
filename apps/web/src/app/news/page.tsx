import { NewsPage } from "@/components/news-page";

export const metadata = { title: "News · Vouchbook" };

export default function News() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">News</h1>
      <p className="mt-2 max-w-xl text-sm text-paper-2">What is moving the tokens creators are calling. Filter by a token that has a market here.</p>
      <div className="mt-8">
        <NewsPage />
      </div>
    </div>
  );
}
