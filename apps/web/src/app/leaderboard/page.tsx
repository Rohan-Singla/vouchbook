import { Leaderboard } from "@/components/leaderboard";

export const metadata = { title: "Leaderboard · Vouchbook" };

export default function LeaderboardPage() {
  return (
    <div className="py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Leaderboard</h1>
      <p className="mt-2 text-sm text-paper-2">Creators who called it, and the traders who read them best.</p>
      <div className="mt-8">
        <Leaderboard />
      </div>
    </div>
  );
}
