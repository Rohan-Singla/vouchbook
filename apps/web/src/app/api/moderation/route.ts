import { NextResponse } from "next/server";
import { readModeration } from "@/lib/moderation";

/** Public: markets hidden from listings, and markets being cancelled, so every page can say so. */
export async function GET() {
  const m = await readModeration();
  return NextResponse.json(
    {
      hidden: m.hidden.map((h) => ({ takeId: h.takeId, reason: h.reason })),
      cancelling: m.cancels.filter((c) => c.status === "pending").map((c) => c.takeId),
      featured: m.featured,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
