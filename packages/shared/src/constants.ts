import { PublicKey } from "@solana/web3.js";

export const CLUSTER = "devnet" as const;
export const DEFAULT_RPC = "https://api.devnet.solana.com";

export const TAKE_REGISTRY_PROGRAM_ID = new PublicKey("6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb");
export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/** pm-AMM devnet mock USDC, 6 decimals. */
export const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
export const USDC_DECIMALS = 6;

export const PM_AMM_FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";

/** Live trading must last at least this long (plus a minute of margin) for a take to open. */
export const MIN_LIVE_SECS_AT_LAUNCH = 300;

/** Minimum pre-market totals a creator can pick, in mUSDC (the bet vault's `min_total`). */
export const MIN_TOTALS = [10, 50, 100, 500] as const;
export const DEFAULT_MIN_TOTAL = 50;

/**
 * Planned creator fee (mainnet; on devnet it is shown, not paid). pm-AMM sends 1% of every trade
 * to the market's authority, today the bet vault, where it joins what pre-market winners split.
 * The plan: when the creator's call is right, half of that (0.5% of live trading volume) goes to
 * the creator and half to pre-market winners; when it is wrong, all of it goes to pre-market winners.
 */
export const CREATOR_FEE_BPS = 50;
export const creatorFeeOf = (tradedUsdc: number) => (tradedUsdc * CREATOR_FEE_BPS) / 10_000;
