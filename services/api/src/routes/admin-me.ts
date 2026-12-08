import { reviewerCheck } from "../lib/admin";

/**
 * Whether this request may use /admin: { admin, as, tokenRejected }. Shows or hides the Admin link;
 * tokenRejected tells the browser its stored review token is wrong and can be dropped.
 */
export async function GET(req: Request) {
  const { who, tokenRejected } = await reviewerCheck(req);
  return Response.json({ admin: !!who, as: who, tokenRejected }, { headers: { "cache-control": "no-store" } });
}
