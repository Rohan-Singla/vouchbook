import { PublicKey } from "@solana/web3.js";
import { ACTION_HEADERS, BLINK_MAX_USDC, actionError, actionJson, blinkTransaction, visitorHeaders } from "@/lib/blink";
import { pct, shortTime, usd } from "@/lib/format";
import { backOdds, fetchTake, questionOf, takingBets } from "@/lib/takes";

/** The market as a blink: its question, the creator's words, and Back / Fade buttons. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const take = Number.isInteger(id) ? await fetchTake(id).catch(() => null) : null;
  if (!take) return actionError("no such market", 404);
  const origin = new URL(req.url).origin;
  const odds = backOdds(take);
  const open = takingBets(take);
  const href = (action: "back" | "fade", amount: string) => `/actions/take/${id}?action=${action}&amount=${amount}`;
  return actionJson({
    type: "action",
    icon: `${origin}/take/${id}/opengraph-image`,
    title: questionOf(take, usd, shortTime),
    description: `${take.quote ? `@${take.handle}: "${take.quote}" ` : ""}Back @${take.handle} if you think they're right, fade if not.${odds === null ? "" : ` Market says ${pct(odds)} they're right.`} Devnet, play money (mUSDC). Betting means you accept the terms at ${origin}/terms.`,
    label: "Back or fade",
    disabled: !open,
    ...(open ? {} : { error: { message: take.resolution ? "This market is settled." : "This market is not taking bets right now." } }),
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
  const id = Number((await params).id);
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
  const take = Number.isInteger(id) ? await fetchTake(id).catch(() => null) : null;
  if (!take) return actionError("no such market", 404);
  try {
    // To the cent, rounded: flooring 2.3 * 100 gives 229 in floating point.
    const amount = Math.round(usdc * 100) / 100;
    const transaction = await blinkTransaction(take, account, action, amount, visitorHeaders(req));
    return actionJson({ type: "transaction", transaction, message: `${action === "back" ? "Backed" : "Faded"} @${take.handle} with ${amount} mUSDC on Vouchbook.` });
  } catch (e) {
    return actionError(String(e instanceof Error ? e.message : e).slice(0, 200));
  }
}
