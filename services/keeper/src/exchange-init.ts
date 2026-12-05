// One-time: create the exchange Config PDA and its mUSDC vault (the config PDA's token account).
import { getOrCreateAssociatedTokenAccount } from "@solana/spl-token";
import { TAKER_FEE_BPS, USDC_MINT, exchangePdas } from "@backtake/shared";
import { connection, curator } from "./env";
import { exchange } from "./exchange";

const program = exchange(curator);
const config = exchangePdas.config();
const existing = await program.account.config.fetchNullable(config);
if (existing) {
  console.log(`exchange config exists: operator ${existing.operator}, vault ${existing.vault}, fee ${existing.takerFeeBps} bps`);
} else {
  const vault = await getOrCreateAssociatedTokenAccount(connection, curator, USDC_MINT, config, true);
  const sig = await program.methods
    .initConfig(curator.publicKey, TAKER_FEE_BPS)
    .accounts({ mint: USDC_MINT, vault: vault.address, admin: curator.publicKey })
    .rpc();
  console.log(`exchange config ${config} created, vault ${vault.address}: ${sig}`);
}
