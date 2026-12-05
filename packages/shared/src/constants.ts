import { PublicKey } from "@solana/web3.js";

export const CLUSTER = "devnet" as const;
export const DEFAULT_RPC = "https://api.devnet.solana.com";

export const TAKE_REGISTRY_PROGRAM_ID = new PublicKey("6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb");
export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/** pm-AMM devnet mock USDC, 6 decimals. */
export const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
export const USDC_DECIMALS = 6;

export const PM_AMM_FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";

/** launch_bet_vault requires market_end_ts > now + 300 at launch time. */
export const MIN_LIVE_SECS_AT_LAUNCH = 300;

/** Minimum pre-market totals a creator can pick, in mUSDC (the bet vault's `min_total`). */
export const MIN_TOTALS = [10, 50, 100, 500] as const;
export const DEFAULT_MIN_TOTAL = 50;
