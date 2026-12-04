// One-time: create the registry Config PDA with the curator and resolver roles.
import { PublicKey } from "@solana/web3.js";
import { TAKE_REGISTRY_PROGRAM_ID } from "@backtake/shared";
import { curator, registry, resolver } from "./env";

const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], TAKE_REGISTRY_PROGRAM_ID);
const program = registry(curator);

const existing = await program.account.config.fetchNullable(config);
if (existing) {
  console.log(`config already exists: curator ${existing.curator}, resolver ${existing.resolver}, takes ${existing.takeCount}`);
} else {
  const sig = await program.methods
    .initConfig(curator.publicKey, resolver.publicKey)
    .accounts({ admin: curator.publicKey })
    .rpc();
  console.log(`config ${config} created: ${sig}`);
}
