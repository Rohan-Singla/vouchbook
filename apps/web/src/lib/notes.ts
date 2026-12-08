/** Window event the wallet fires when test mUSDC lands; the bell turns it into a notification. */
export const RECEIVED_EVENT = "vouchbook:received";

export function announceReceived(wallet: string, usdc: number) {
  if (typeof window !== "undefined" && usdc >= 1) window.dispatchEvent(new CustomEvent(RECEIVED_EVENT, { detail: { wallet, usdc } }));
}

/**
 * Tells the API that the trade in `sig` was placed from a Tail link of `tailed`'s bet. The API
 * checks the trade on chain data before notifying anyone; a failure here only loses the notes.
 */
export function recordTail(wallet: string, sig: string, tailed: string) {
  fetch("/api/notifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet, tail: { sig, tailed } }),
  }).catch(() => {});
}
