import { query } from "../lib/http";
import { postId, postOrSaved } from "../lib/x";

/** ?url=<x.com status link> or ?id=<status id>: the post, or our saved copy (`deleted: true`) if X dropped it, or 404. */
export async function GET(req: Request) {
  const q = query(req);
  const id = q.get("id") ?? postId(q.get("url") ?? "");
  if (!id || !/^\d{1,25}$/.test(id)) return Response.json({ error: "not an x.com post link" }, { status: 400 });
  const post = await postOrSaved(id);
  if (!post) return Response.json({ error: "post not found or not public" }, { status: 404 });
  return Response.json(post, { headers: { "cache-control": "public, max-age=600" } });
}
