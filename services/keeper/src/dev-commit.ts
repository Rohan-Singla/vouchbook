// Dev helper: stake on a take's bet vault from a local test wallet.
//   bun run dev:commit <takeId> <wallet-name> <yes|no> <amount>
import { loadKeypair, pmAmm, registry } from "./env";
import { takePda } from "./registry";

const [id, name, side, amount] = process.argv.slice(2);
const kp = loadKeypair(name);
const take = await registry(kp).account.take.fetch(takePda(Number(id)));
const sig = await pmAmm(kp).send.betCommit(take.betVault, side as "yes" | "no", Number(amount));
console.log(`${name} committed ${amount} on ${side} to take #${id}: ${sig}`);
