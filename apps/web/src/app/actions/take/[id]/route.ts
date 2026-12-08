import { PublicKey } from "@solana/web3.js";
import { ACTION_HEADERS, BLINK_MAX_USDC, actionError, actionJson, blinkMarket, blinkTransaction, visitorHeaders } from "@/lib/blink";
import { pct, shortTime, usd } from "@/lib/format";
import { idOfSlug, marketPath } from "@/lib/market-path";
import { backOdds, questionOf } from "@/lib/takes";

/** The market as a blink: its question, the creator's words, and Back / Fade buttons. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = idOfSlug((await params).id);
  if (!Number.isSafeInteger(id) || id < 0) return actionError("no such market", 404);
  const got = await blinkMarket(id, visitorHeaders(req)).catch(() => null);
  if (!got) return actionError("Vouchbook could not be reached; try again in a moment", 503);
  const { take, closed } = got;
  if (!take) return actionError("no such market", 404);
  const origin = new URL(req.url).origin;
  const odds = backOdds(take);
  const open = !closed;
  const href = (action: "back" | "fade", amount: string) => `/actions/take/${id}?action=${action}&amount=${amount}`;
  return actionJson({
    type: "action",
    icon: `${origin}${marketPath(id)}/opengraph-image`,
    title: questionOf(take, usd, shortTime),
    description: `${take.quote ? `@${take.handle}: "${take.quote}" ` : ""}Back @${take.handle} if you think they're right, fade if not.${odds === null ? "" : ` Market says ${pct(odds)} they're right.`} Devnet, play money (mUSDC). Betting means you accept the terms at ${origin}/terms.`,
    label: "Back or fade",
    disabled: !open,
    ...(closed ? { error: { message: closed } } : {}),
    links: {
      actions: [
        { type: "transaction", label: "Back 10", href: href("back", "10") },
        { type: "transaction", label: "Fade 10", href: href("fade", "10") },
        {
          type: "transaction",
          label: "Back",
          href: href("back", "{amount}"),
          parameters: [{ type: "number", name: "amount", label: "mUSDC to back", required: true, min: 1, max: BLINK_MAX_USDC }],
        },
        {
          type: "transaction",
          label: "Fade",
          href: href("fade", "{amount}"),
          parameters: [{ type: "number", name: "amount", label: "mUSDC to fade", required: true, min: 1, max: BLINK_MAX_USDC }],
        },
      ],
    },
  });
}

export const OPTIONS = () => new Response(null, { headers: ACTION_HEADERS });

/** { account } → the unsigned transaction for that wallet's bet. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = idOfSlug((await params).id);
  const q = new URL(req.url).searchParams;
  const action = q.get("action");
  const usdc = Number(q.get("amount"));
  if (action !== "back" && action !== "fade") return actionError("pick back or fade");
  if (!(usdc >= 1 && usdc <= BLINK_MAX_USDC)) return actionError(`bet between 1 and ${BLINK_MAX_USDC} mUSDC`);
  let account: PublicKey;
  try {
    account = new PublicKey(((await req.json()) as { account?: string }).account ?? "");
  } catch {
    return actionError("send the wallet address as `account`");
  }
  if (!Number.isSafeInteger(id) || id < 0) return actionError("no such market", 404);
  const got = await blinkMarket(id, visitorHeaders(req)).catch(() => null);
  if (!got) return actionError("Vouchbook could not be reached; try again in a moment", 503);
  const { take, closed } = got;
  if (!take) return actionError("no such market", 404);
  if (closed) return actionError(closed, 409);
  try {
    // To the cent, rounded: flooring 2.3 * 100 gives 229 in floating point.
    const amount = Math.round(usdc * 100) / 100;
    const transaction = await blinkTransaction(take, account, action, amount, visitorHeaders(req));
    return actionJson({ type: "transaction", transaction, message: `${action === "back" ? "Backed" : "Faded"} @${take.handle} with ${amount} mUSDC on Vouchbook.` });
  } catch (e) {
    return actionError(String(e instanceof Error ? e.message : e).slice(0, 200));
  }
}
