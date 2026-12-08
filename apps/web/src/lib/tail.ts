/** Market page link that opens the slip on the same side and amount as someone else's bet. */
export const tailHref = (takeId: number, action: "back" | "fade", usdc: number, wallet: string) =>
  `/take/${takeId}?side=${action}&amt=${Math.max(1, Math.round(usdc))}&tail=${wallet}`;

/**
 * Only orders and buys are bets worth copying; sells, claims and refunds are exits. Your own bet
 * (`wallet` is `me`) is not offered: there is nobody to tail.
 */
export const tailable = (kind: string, action: string | null, wallet?: string | null, me?: string | null): action is "back" | "fade" =>
  (kind === "order" || kind === "buy") && (action === "back" || action === "fade") && !(me && wallet === me);
