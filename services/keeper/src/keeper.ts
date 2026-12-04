// Keeper: moves every take through its lifecycle. Each tick, per take:
//
//   open, challenge closed, launchable     -> launchBetVault
//   open, challenge closed, not launchable -> registry Refunded (challengers call refundBet)
//   open, deadline + finality passed       -> observe price, record_resolution (registry derives outcome)
//   open, no valid price for MAX_WAIT_SECS -> registry Void
//   resolved in registry                   -> resolveBetVault with the registry's outcome, then settle
//   void in registry, vault grace passed   -> voidBetVault (permissionless), so claim_bet refunds stakes
//
// The registry is written before the vault is resolved, and the vault is resolved from the
// registry's recorded outcome. So the two can never disagree, and a retry never re-reads prices
// once an outcome exists. Every step is re-derived from chain state, so restarts are safe.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { BN } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import { mapAnchorError, type BetVaultAccount, type MarketAccount } from "@pm-amm/sdk";
import { formatPrice, priceFromNumber, MIN_LIVE_SECS_AT_LAUNCH } from "@backtake/shared";
import { curator, pmAmm, registry, resolver } from "./env";
import { observe, publicEvidenceUrl } from "./price-source";
import { allTakes, configPda, priceFromChain, priceToChain, takePda, variant } from "./registry";

const TICK_MS = Number(process.env.TICK_MS ?? 15_000);
/** Wait this long after the deadline so the last candle in the window is final. */
const FINALITY_SECS = 90;
/** Give up on a price after this long and void the take. */
const MAX_WAIT_SECS = 6 * 3600;
const EVIDENCE_DIR = resolve(import.meta.dirname, "../evidence");

const curatorRegistry = registry(curator);
const resolverRegistry = registry(resolver);
const amm = pmAmm(curator);
const resolverAmm = pmAmm(resolver);

// Written straight to a file: stdout through pnpm/tsx into a pipe was buffered and lost lines.
const LOG_FILE = process.env.KEEPER_LOG ?? resolve(import.meta.dirname, "../keeper.log");
const out = (line: string) => {
  console.log(line);
  appendFileSync(LOG_FILE, line + "\n");
};
const log = (id: number, msg: string) => out(`${new Date().toISOString().slice(11, 19)} take #${id} ${msg}`);
const errMsg = (e: unknown) => {
  const mapped = mapAnchorError(e);
  return mapped ? `${mapped.name} (${mapped.code})` : String((e as Error)?.message ?? e).split("\n")[0];
};

type TakeAccount = Awaited<ReturnType<typeof curatorRegistry.account.take.fetch>>;

/** Terminal takes need nothing more once their vault is settled or voided. */
const finished = (status: string, v: BetVaultAccount) =>
  (status === "resolved" && v.settled) || (status === "void" && v.voided) || status === "refunded" || status === "cancelled";

async function tick() {
  const now = Math.floor(Date.now() / 1000);
  const takes = await allTakes(curatorRegistry);
  if (takes.length === 0) return;

  // Two batched reads per tick, however many takes there are.
  const vaults = (await amm.program.account.betVault.fetchMultiple(takes.map((t) => t.account.betVault))) as (BetVaultAccount | null)[];
  const launched = vaults.filter((v): v is BetVaultAccount => !!v?.launched).map((v) => v.market);
  const markets = launched.length ? ((await amm.program.account.market.fetchMultiple(launched)) as (MarketAccount | null)[]) : [];
  const marketBy = new Map(launched.map((k, i) => [k.toBase58(), markets[i]]));

  for (const [i, { account: take }] of takes.entries()) {
    const id = take.id.toNumber();
    const vault = vaults[i];
    const status = variant(take.status);
    if (!vault || finished(status, vault)) continue;
    const market = vault.launched ? (marketBy.get(vault.market.toBase58()) ?? null) : null;
    try {
      if (status === "open") await stepOpen(id, take, vault, now);
      else if (status === "resolved") await stepResolved(id, take, vault, market);
      else if (status === "void") await stepVoid(id, take.betVault, vault, market, now);
    } catch (e) {
      log(id, `${status} step failed: ${errMsg(e)}`);
    }
  }
}

async function stepOpen(id: number, take: TakeAccount, vault: BetVaultAccount, now: number) {
  const commitEnd = take.commitEndTs.toNumber();
  const deadline = take.deadlineTs.toNumber();

  if (!vault.launched) {
    if (now < commitEnd) return;
    const yes = vault.yesTotal.toNumber();
    const no = vault.noTotal.toNumber();
    const stillInTime = vault.marketEndTs.toNumber() > now + MIN_LIVE_SECS_AT_LAUNCH + 5;
    const launchable = yes > 0 && no > 0 && yes + no >= vault.minTotal.toNumber() && stillInTime;
    if (launchable) {
      try {
        const { marketPda } = await amm.send.launchBetVault(take.betVault);
        log(id, `launched, market ${marketPda} at ${((yes / (yes + no)) * 100).toFixed(1)}% YES`);
        return;
      } catch (e) {
        log(id, `launch failed: ${errMsg(e)}`);
        if (stillInTime) return; // retry next tick
      }
    }
    await curatorRegistry.methods
      .closeWithoutOutcome({ refunded: {} })
      .accounts({ take: takePda(id), curator: curator.publicKey })
      .rpc();
    log(id, `refunded: yes=${yes / 1e6} no=${no / 1e6}, challengers can reclaim their stakes`);
    return;
  }

  if (now < deadline + FINALITY_SECS) return;

  const obs = await observe(take.network, take.pool, deadline, take.observationWindowSecs);
  if (!obs.ok) {
    if (now > deadline + MAX_WAIT_SECS) {
      await curatorRegistry.methods
        .closeWithoutOutcome({ void: {} })
        .accounts({ take: takePda(id), curator: curator.publicKey })
        .rpc();
      log(id, `void: ${obs.reason}`);
    } else {
      log(id, `waiting for price: ${obs.reason}`);
    }
    return;
  }

  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(resolve(EVIDENCE_DIR, `take-${id}.json`), obs.obs.rawBody);

  // The program derives the outcome from `observed`; the vault is resolved from that next tick
  // (or right below), never from a second price read.
  const observed = priceFromNumber(obs.obs.price);
  await resolverRegistry.methods
    .recordResolution({
      observed: priceToChain(observed),
      observedAt: new BN(obs.obs.observedAt),
      evidenceHash: Array.from(obs.obs.evidenceHash),
      evidenceUri: publicEvidenceUrl(take.network, take.pool, deadline, take.observationWindowSecs),
    })
    .accounts({ config: configPda(), take: takePda(id), resolver: resolver.publicKey })
    .rpc();
  log(id, `recorded ${formatPrice(observed)} vs ${formatPrice(priceFromChain(take.threshold))}`);

  const recorded = await resolverRegistry.account.take.fetch(takePda(id));
  await stepResolved(id, recorded, vault, await amm.fetchMarket(vault.market));
}

async function stepResolved(id: number, take: TakeAccount, vault: BetVaultAccount, market: MarketAccount | null) {
  if (!take.resolution) throw new Error("status resolved without a resolution");
  const side = variant(take.resolution.outcome) as "yes" | "no";
  // BetVault.winningSide stays 0 until settle; the market holds the resolution.
  if (market && !market.resolved) {
    await resolverAmm.send.resolveBetVault(take.betVault, side);
    log(id, `vault resolved ${side.toUpperCase()}`);
  }
  if (!vault.settled) {
    await amm.send.settleBetVault(take.betVault);
    log(id, "settled, winners can claim");
  }
}

async function stepVoid(id: number, betVault: PublicKey, vault: BetVaultAccount, market: MarketAccount | null, now: number) {
  if (vault.voided || market?.resolved) return;
  const opensAt = vault.marketEndTs.toNumber() + vault.voidGraceSecs.toNumber();
  if (now < opensAt) return;
  await amm.send.voidBetVault(betVault);
  log(id, "bet vault voided, every challenger can reclaim their stake");
}

out(`keeper up: curator ${curator.publicKey}, resolver ${resolver.publicKey}, tick ${TICK_MS}ms`);
for (;;) {
  try {
    await tick();
  } catch (e) {
    out(`tick failed: ${errMsg(e)}`);
  }
  await new Promise((r) => setTimeout(r, TICK_MS));
}
