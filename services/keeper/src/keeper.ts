// Keeper: moves every open take through its lifecycle.
//
//   challenge closed, both sides staked  -> launchBetVault
//   challenge closed, cannot launch      -> registry Refunded (challengers call refundBet)
//   deadline + finality passed            -> observe price, resolveBetVault, record_resolution
//   vault resolved, not settled           -> settleBetVault
//   no valid price for MAX_WAIT_SECS      -> registry Void (vault voids after its grace period)
//
// Every step is idempotent and re-derived from chain state each tick, so a crash or restart
// in the middle of a step is safe.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { BN } from "@anchor-lang/core";
import { mapAnchorError } from "@pm-amm/sdk";
import { formatPrice, priceFromNumber, priceGt, MIN_LIVE_SECS_AT_LAUNCH } from "@backtake/shared";
import { curator, fetchVault, pmAmm, registry, resolver } from "./env";
import { observe } from "./price-source";
import { configPda, priceFromChain, priceToChain, takePda, variant } from "./registry";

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

async function tick() {
  const now = Math.floor(Date.now() / 1000);
  const takes = await curatorRegistry.account.take.all();
  for (const { account: take } of takes) {
    if (variant(take.status) !== "open") continue;
    const id = take.id.toNumber();
    try {
      await step(id, take, now);
    } catch (e) {
      log(id, `step failed: ${errMsg(e)}`);
    }
  }
}

async function step(id: number, take: TakeAccount, now: number) {
  const vault = await fetchVault(amm, take.betVault);
  const commitEnd = take.commitEndTs.toNumber();
  const deadline = take.deadlineTs.toNumber();

  if (!vault.launched) {
    if (now < commitEnd) return;
    const yes = vault.yesTotal.toNumber();
    const no = vault.noTotal.toNumber();
    const launchable =
      yes > 0 && no > 0 && yes + no >= vault.minTotal.toNumber() &&
      vault.marketEndTs.toNumber() > now + MIN_LIVE_SECS_AT_LAUNCH + 5;
    if (launchable) {
      try {
        const { marketPda } = await amm.send.launchBetVault(take.betVault);
        log(id, `launched, market ${marketPda} at ${((yes / (yes + no)) * 100).toFixed(1)}% YES`);
        return;
      } catch (e) {
        log(id, `launch failed: ${errMsg(e)}`);
        if (vault.marketEndTs.toNumber() > now + MIN_LIVE_SECS_AT_LAUNCH + 5) return; // retry next tick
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

  // Resolution. Compute the outcome exactly as the registry program will, from the same Price.
  const obs = await observe(take.network, take.pool, deadline, take.observationWindowSecs);
  if (!obs.ok) {
    if (now > deadline + MAX_WAIT_SECS) {
      await curatorRegistry.methods
        .closeWithoutOutcome({ void: {} })
        .accounts({ take: takePda(id), curator: curator.publicKey })
        .rpc();
      log(id, `void: ${obs.reason}. The bet vault refunds everyone after its grace period.`);
    } else {
      log(id, `waiting for price: ${obs.reason}`);
    }
    return;
  }
  const observed = priceFromNumber(obs.obs.price);
  const threshold = priceFromChain(take.threshold);
  const side = priceGt(observed, threshold) ? "yes" : "no";

  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(resolve(EVIDENCE_DIR, `take-${id}.json`), obs.obs.rawBody);

  // BetVault.winningSide stays 0 until settle; the market holds the resolution.
  const market = await amm.fetchMarket(vault.market);
  if (!market) throw new Error(`market ${vault.market} not found`);
  if (!market.resolved) {
    await resolverAmm.send.resolveBetVault(take.betVault, side);
    log(id, `resolved ${side.toUpperCase()}: ${formatPrice(observed)} vs ${formatPrice(threshold)}`);
  } else if ((market.winningSide === 1 ? "yes" : "no") !== side) {
    // Should be impossible: the price source returned different data on a retry.
    log(id, `market already resolved ${market.winningSide === 1 ? "YES" : "NO"} but the price now says ${side}; not recording`);
    return;
  }

  // Public mirror of the same data, no key. The hash covers the body we actually used.
  const publicUrl = obs.obs.sourceUrl.replace(
    /^https:\/\/pro-api\.coingecko\.com\/api\/v3\/onchain/,
    "https://api.geckoterminal.com/api/v2",
  );
  await resolverRegistry.methods
    .recordResolution({
      observed: priceToChain(observed),
      observedAt: new BN(obs.obs.observedAt),
      evidenceHash: Array.from(obs.obs.evidenceHash),
      evidenceUri: publicUrl,
    })
    .accounts({ config: configPda(), take: takePda(id), resolver: resolver.publicKey })
    .rpc();
  log(id, "resolution recorded in registry");

  const fresh = await fetchVault(amm, take.betVault);
  if (!fresh.settled) {
    await amm.send.settleBetVault(take.betVault);
    log(id, "settled, winners can claim");
  }
}

/** Settles takes the registry already marked resolved but whose vault is not settled yet. */
async function settleStragglers() {
  const takes = await curatorRegistry.account.take.all();
  for (const { account: take } of takes) {
    if (variant(take.status) !== "resolved") continue;
    const vault = await fetchVault(amm, take.betVault);
    if (!vault.settled) {
      await amm.send.settleBetVault(take.betVault).catch((e) => log(take.id.toNumber(), `settle failed: ${errMsg(e)}`));
      log(take.id.toNumber(), "settled (straggler)");
    }
  }
}

out(`keeper up: curator ${curator.publicKey}, resolver ${resolver.publicKey}, tick ${TICK_MS}ms`);
for (;;) {
  try {
    await tick();
    await settleStragglers();
  } catch (e) {
    out(`tick failed: ${errMsg(e)}`);
  }
  await new Promise((r) => setTimeout(r, TICK_MS));
}

