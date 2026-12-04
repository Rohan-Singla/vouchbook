// Refund the stakes of a bet vault that can no longer launch.  node refund.cjs <vault>
const fs = require("fs");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const kp = (n) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(`keys/${n}.json`, "utf8"))));
const client = (k) => PmAmmClient.fromProvider(new AnchorProvider(conn, new Wallet(k), { commitment: "confirmed" }),
  new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"), new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"));
(async () => {
  const vault = new PublicKey(process.argv[2]);
  for (const n of ["creator", "fader"]) console.log(n, "refundBet", await client(kp(n)).send.refundBet(vault));
})().catch((e) => { console.error(e.message); process.exit(1); });
