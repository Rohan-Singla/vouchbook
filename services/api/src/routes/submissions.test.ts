import { beforeEach, describe, expect, mock, test } from "bun:test";

// Who the request is signed in as, set per test. Null means not signed in.
let signedIn: { handle: string; id: string } | null = null;
// What the route would have written to Postgres.
let saved: Record<string, unknown>[] = [];

const AUTHOR = { id: "111", handle: "caller" };
const POST = {
  id: "2000000000000000001",
  text: "Fear & Greed back above 60 by the end of the month",
  createdAt: "2026-12-01T00:00:00.000Z",
  likes: 10,
  replies: 2,
  author: { ...AUTHOR, name: "Caller", avatar: null, verified: false },
};

mock.module("../lib/x-auth", () => ({
  verifiedX: async () => signedIn,
  xLoginRequired: () => true,
}));
mock.module("../lib/x", () => ({
  postId: (url: string) => url.match(/\/status\/(\d+)/)?.[1] ?? null,
  fetchPost: async () => POST,
}));
mock.module("../lib/submissions", () => ({
  addSubmission: async (s: Record<string, unknown>) => {
    saved.push(s);
    return { id: "test", status: "pending", ...s };
  },
  listSubmissions: async () => [],
}));
mock.module("@backtake/db", () => ({ allow: async () => true, redis: () => ({ del: async () => 1 }), withDeadline: <T,>(p: Promise<T>) => p, cached: (_k: string, _t: number, f: () => unknown) => f(), pg: () => { throw new Error("no database in tests"); } }));

const { POST: submit } = await import("./submissions");

/** A Fear & Greed request needs no CoinGecko pool lookup, so the test stays offline. */
function request() {
  const day = Math.ceil(Date.now() / 86_400_000 + 3) * 86_400;
  return new Request("http://test/api/submissions", {
    method: "POST",
    body: JSON.stringify({
      post: `https://x.com/${AUTHOR.handle}/status/${POST.id}`,
      kind: "fear-greed",
      above: "60",
      side: "yes",
      deadlineTs: day,
      challengeMins: 60,
      minTotal: 50,
    }),
  });
}

describe("POST /api/submissions: who can list a post", () => {
  beforeEach(() => {
    saved = [];
  });

  test("not signed in with X is refused", async () => {
    signedIn = null;
    const res = await submit(request());
    expect(res.status).toBe(401);
    expect(saved).toHaveLength(0);
  });

  test("someone other than the author can list it, as a community listing", async () => {
    signedIn = { handle: "follower", id: "222" };
    const res = await submit(request());
    expect(res.status).toBe(200);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ byCreator: false, submittedBy: "follower", handle: "caller" });
  });

  test("the author's listing is confirmed by the creator", async () => {
    signedIn = { handle: "caller-old-name", id: AUTHOR.id };
    const res = await submit(request());
    expect(res.status).toBe(200);
    // Matched by X id, and shown under the post's current handle.
    expect(saved[0]).toMatchObject({ byCreator: true, submittedBy: "caller", handle: "caller" });
  });

  test("a handle that matches but a different X id is not the author", async () => {
    signedIn = { handle: "caller", id: "999" };
    const res = await submit(request());
    expect(res.status).toBe(200);
    expect(saved[0]).toMatchObject({ byCreator: false, submittedBy: "caller" });
  });
});
