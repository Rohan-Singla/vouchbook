import { PublicKey } from "@solana/web3.js";

export const CLUSTER = "devnet" as const;
/** The community Telegram group: help, new markets, feedback. */
export const TELEGRAM_URL = "https://t.me/+LdAnu-z5NrRkZjJl";
export const DEFAULT_RPC = "https://api.devnet.solana.com";

export const TAKE_REGISTRY_PROGRAM_ID = new PublicKey("6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb");
export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/** pm-AMM devnet mock USDC, 6 decimals. */
export const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
export const USDC_DECIMALS = 6;

export const PM_AMM_FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";

/** launch_bet_vault requires market_end_ts > now + 300 at launch time. */
export const MIN_LIVE_SECS_AT_LAUNCH = 300;

/** create_bet_vault rejects a live phase over 30 days (InvalidMarketDuration, 6035). */
export const MAX_LIVE_SECS = 30 * 86400;

/** Minimum pre-market totals a creator can pick, in mUSDC (the bet vault's `min_total`). */
export const MIN_TOTALS = [10, 50, 100, 500] as const;
export const DEFAULT_MIN_TOTAL = 50;

/**
 * Planned fee split (mainnet; on devnet it is shown, not paid). Every live trade pays pm-AMM's 2%
 * fee: 1% goes to pm-AMM's protocol and 1% to the market's authority, today the bet vault, where it
 * joins what pre-market winners split. The plan for that 1%, in basis points of live volume:
 * the post's author 0.4% when the call is right (claimed by signing in with X, whoever listed the
 * market), the lister 0.2%, the platform 0.2%, and pre-market winners 0.2%, plus the author's 0.4%
 * when the call is wrong or unclaimed after 90 days.
 */
export const CREATOR_FEE_BPS = 40;
export const LISTER_FEE_BPS = 20;
export const PLATFORM_FEE_BPS = 20;
export const WINNERS_FEE_BPS = 20;
export const CREATOR_CLAIM_DAYS = 90;
export const creatorFeeOf = (tradedUsdc: number) => (tradedUsdc * CREATOR_FEE_BPS) / 10_000;

/** The on-chain registry stores at most this many bytes of the creator's words (MAX_QUOTE). */
export const MAX_QUOTE_BYTES = 280;

/**
 * `s` cut to `max` UTF-8 bytes on a character boundary, ending in "…" when anything was cut. Emoji
 * and symbols take 2 to 4 bytes, so a post well under 280 characters can still be over 280 bytes.
 */
export function fitBytes(s: string, max = MAX_QUOTE_BYTES): string {
  const enc = new TextEncoder();
  if (enc.encode(s).length <= max) return s;
  let out = "";
  let used = 0;
  const room = max - enc.encode("…").length;
  for (const ch of s) {
    const n = enc.encode(ch).length;
    if (used + n > room) break;
    out += ch;
    used += n;
  }
  return out.trimEnd() + "…";
}

/** UTF-8 length of `s`, as the registry counts it. */
export const byteLength = (s: string) => new TextEncoder().encode(s).length;

/**
 * The house wallet (keys/house.json): seeds both sides of every listed pre-market so markets go
 * live. Shown as "House", kept off the leaderboard and out of notifications, and never tailable.
 */
export const HOUSE_WALLET = "DVBbSYxMxaKs6zhyMjQP7RQ5pYmvpAj6or2ktDwhb4cc";
