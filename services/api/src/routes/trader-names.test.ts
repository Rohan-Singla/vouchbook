import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { traderNameMessage } from "@backtake/shared";

// Who the request is signed in as, set per test.
let signedIn: { handle: string; id: string; avatar: string | null; wallets: string[] } | null = null;
// The SQL the route ran, as text.
let queries: string[] = [];

mock.module("../lib/x-auth", () => ({ verifiedX: async () => signedIn }));
mock.module("@backtake/db", () => ({
  allow: async () => true,
  cached: (_k: string, _t: number, f: () => unknown) => f(),
  redis: () => ({ del: async () => 1 }),
  withDeadline: <T>(p: Promise<T>) => p,
  pg: () => (strings: TemplateStringsArray) => {
    queries.push(strings.join("?"));
    return Promise.resolve([]);
  },
}));

const { POST } = await import("./trader-names");

/** Ed25519 signature of `message` by a Solana keypair, base64, as a browser wallet returns it. */
function signWith(kp: Keypair, message: string) {
  const seed = Buffer.from(kp.secretKey.slice(0, 32));
  const key = createPrivateKey({
    key: { kty: "OKP", crv: "Ed25519", d: seed.toString("base64url"), x: Buffer.from(kp.publicKey.toBytes()).toString("base64url") },
    format: "jwk",
  });
  return sign(null, Buffer.from(message), key).toString("base64");
}

const post = (body: unknown) =>
  POST(new Request("http://test/api/trader-names", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

describe("POST /api/trader-names", () => {
  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();
  const now = () => Math.floor(Date.now() / 1000);

  beforeEach(() => {
    signedIn = { handle: "trader", id: "42", avatar: null, wallets: [] };
    queries = [];
  });

  test("needs an X sign-in", async () => {
    signedIn = null;
    expect((await post({ wallet, show: true })).status).toBe(401);
  });

  test("accepts a browser wallet's signature of the message", async () => {
    const ts = now();
    const res = await post({ wallet, show: true, ts, signature: signWith(kp, traderNameMessage("trader", wallet, ts)) });
    expect(res.status).toBe(200);
    expect(queries.some((q) => q.includes("INSERT INTO trader_names"))).toBe(true);
  });

  test("refuses a signature from another wallet", async () => {
    const ts = now();
    const res = await post({ wallet, show: true, ts, signature: signWith(Keypair.generate(), traderNameMessage("trader", wallet, ts)) });
    expect(res.status).toBe(403);
    expect(queries).toHaveLength(0);
  });

  test("refuses a message signed for a different handle", async () => {
    const ts = now();
    const res = await post({ wallet, show: true, ts, signature: signWith(kp, traderNameMessage("someone_else", wallet, ts)) });
    expect(res.status).toBe(403);
  });

  test("refuses an old signed message", async () => {
    const ts = now() - 3600;
    const res = await post({ wallet, show: true, ts, signature: signWith(kp, traderNameMessage("trader", wallet, ts)) });
    expect(res.status).toBe(400);
  });

  test("the Privy embedded wallet needs no signature", async () => {
    signedIn!.wallets = [wallet];
    expect((await post({ wallet, show: true })).status).toBe(200);
  });

  test("turning it off deletes only the caller's own row", async () => {
    expect((await post({ wallet, show: false })).status).toBe(200);
    expect(queries[0]).toContain("DELETE FROM trader_names WHERE wallet = ? AND x_id = ?");
  });
});
