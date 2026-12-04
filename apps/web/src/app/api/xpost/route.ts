import { NextResponse, type NextRequest } from "next/server";
import { fetchPost, postId } from "@/lib/x";

/** ?url=<x.com status link> or ?id=<status id>: the post's text, author and engagement, or 404. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const id = q.get("id") ?? postId(q.get("url") ?? "");
  if (!id || !/^\d{1,25}$/.test(id)) return NextResponse.json({ error: "not an x.com post link" }, { status: 400 });
  const post = await fetchPost(id);
  if (!post) return NextResponse.json({ error: "post not found or not public" }, { status: 404 });
  return NextResponse.json(post, { headers: { "cache-control": "public, max-age=600" } });
}
