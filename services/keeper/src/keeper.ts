// Keeper: moves every take through its lifecycle. Each tick, per take:
//
//   open, challenge closed, launchable     -> launchBetVault
//   open, challenge closed, not launchable -> registry Refunded (challengers call refundBet)
//   open, deadline + finality passed       -> observe price, record_resolution (registry derives outcome)
//   open, no valid price for MAX_WAIT_SECS -> registry Void
//   resolved in registry                   -> resolveBetVault with the registry's outcome, then settle
//   void in registry, vault grace passed   -> voidBetVault (permissionless), so claim_bet refunds stakes
//   cancelled by an admin (review queue)   -> registry Cancelled during the pre-market; never launched
//
// The registry is written before the vault is resolved, and the vault is resolved from the
// registry's recorded outcome. So the two can never disagree, and a retry never re-reads prices
// once an outcome exists. Every step is re-derived from chain state, so restarts are safe.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { BN } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import { betOddsBps, mapAnchorError, type BetVaultAccount, type MarketAccount } from "@pm-amm/sdk";
import { formatPrice, priceFromNumber, sourceFromChain, MIN_LIVE_SECS_AT_LAUNCH, type MarketKind } from "@backtake/shared";
import { curator, pmAmm, registry, resolver } from "./env";
import { forgetPages, observe, observeExtreme, observeFearGreed, observeRelative, publicEvidenceUrl, type TakeObserveResult } from "./price-source";
import { openTake } from "./open-take";
import { allTakes, configPda, priceFromChain, priceToChain, takePda, variant } from "./registry";

const TICK_MS = Number(process.env.TICK_MS ?? 15_000);
/** Wait this long after the deadline so the last candle in the window is final. */
const FINALITY_SECS = 90;
/** Give up on a price after this long and void the take. */
const MAX_WAIT_SECS = 6 * 3600;
// CoinGecko publishes a day's Fear & Greed value some time the next day (at 12:00 UTC on Dec 5 the
// newest point was Dec 4's, i.e. within 12h of that market's deadline). The wait must end before
// anyone may void the bet vault (voidGraceSecs, 24h after trading ends, which is deadline - 1h
// for these markets), so it stops at 20h.
const MAX_WAIT_FEAR_GREED_SECS = 20 * 3600;
const EVIDENCE_DIR = resolve(import.meta.dirname, "../evidence");
const lastObserve = new Map<number, number>();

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
      if (status === "open") await stepOpen(id, take, vault, market, now);
      else if (status === "resolved") await stepResolved(id, take, vault, market);
      else if (status === "void") await stepVoid(id, take.betVault, vault, market, now);
    } catch (e) {
      log(id, `${status} step failed: ${errMsg(e)}`);
    }
  }
}

async function stepOpen(id: number, take: TakeAccount, vault: BetVaultAccount, market: MarketAccount | null, now: number) {
  const commitEnd = take.commitEndTs.toNumber();
  const deadline = take.deadlineTs.toNumber();

  if (!vault.launched) {
    if (now < commitEnd) return;
    const yes = vault.yesTotal.toNumber();
    const no = vault.noTotal.toNumber();
    const stillInTime = vault.marketEndTs.toNumber() > now + MIN_LIVE_SECS_AT_LAUNCH + 5;
    // pm-AMM refuses a launch outside [1%, 99%] YES (BetVaultInvalidOdds), so refund such a pot now
    // instead of retrying until the live window runs out.
    const odds = yes > 0 && no > 0 ? betOddsBps(yes, no) : 0;
    const launchable = odds >= 100 && odds <= 9900 && yes + no >= vault.minTotal.toNumber() && stillInTime;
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

  // The vault is only ever resolved from a recorded outcome, so a resolved market on an open take
  // means something resolved it out of band. Recording a fresh price could contradict the payout.
  if (market?.resolved) {
    log(id, `market already resolved ${market.winningSide === 1 ? "YES" : "NO"} but the registry is open; not recording, needs a look`);
    return;
  }

  // Back off to one price read a minute once a take has waited 10 minutes, so a thin pool waiting
  // for a trade does not eat the rate limit other takes need.
  if (now > deadline + 600 && now - (lastObserve.get(id) ?? 0) < 60) return;
  lastObserve.set(id, now);
  // A network or parse error counts as "no price yet", so it still reaches the void path below.
  // CoinGecko's aggregated coin prices land a few minutes late; give them five.
  const source = sourceFromChain(take.priceSource);
  if (source === "coingecko-relative" && now < deadline + 300) return;
  const obs = await observeTake(take, source).catch((e: unknown): { ok: false; reason: string } => ({ ok: false, reason: errMsg(e) }));
  if (!obs.ok) {
    if (now > deadline + (source === "coingecko-fear-greed" ? MAX_WAIT_FEAR_GREED_SECS : MAX_WAIT_SECS)) {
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
  let observed: ReturnType<typeof priceFromNumber>;
  try {
    observed = priceFromNumber(obs.obs.value);
    await resolverRegistry.methods
      .recordResolution({
        observed: priceToChain(observed),
        observedAt: new BN(deadline),
        evidenceHash: Array.from(obs.obs.evidenceHash),
        evidenceUri: obs.obs.evidenceUrl,
      })
      .accounts({ config: configPda(), take: takePda(id), resolver: resolver.publicKey })
      .rpc();
  } catch (e) {
    // A value the registry refuses (a zero price, an over-long evidence link) would otherwise
    // retry every tick forever, so it ends in the same void as a missing price. RPC trouble has
    // no program error code and is retried, however late.
    const refused = observed! === undefined || (e as { error?: { errorCode?: unknown } }).error?.errorCode !== undefined;
    if (refused && now > deadline + (source === "coingecko-fear-greed" ? MAX_WAIT_FEAR_GREED_SECS : MAX_WAIT_SECS)) {
      await curatorRegistry.methods
        .closeWithoutOutcome({ void: {} })
        .accounts({ take: takePda(id), curator: curator.publicKey })
        .rpc();
      log(id, `void: could not record ${obs.obs.value}: ${errMsg(e)}`);
      return;
    }
    throw e;
  }
  forgetPages(take.pool);
  log(id, `recorded ${formatPrice(observed)} vs ${formatPrice(priceFromChain(take.threshold))}`);

  const recorded = await resolverRegistry.account.take.fetch(takePda(id));
  await stepResolved(id, recorded, vault, await amm.fetchMarket(vault.market));
}

/** The value a take settles on, from the price source its terms name. */
async function observeTake(take: TakeAccount, source: ReturnType<typeof sourceFromChain>): Promise<TakeObserveResult> {
  const deadline = take.deadlineTs.toNumber();
  const from = take.commitEndTs.toNumber();
  switch (source) {
    case "coingecko-fear-greed":
      return observeFearGreed(deadline);
    case "coingecko-relative":
      return observeRelative(take.pool, from, deadline);
    case "coingecko-onchain-high":
    case "coingecko-onchain-low":
      return observeExtreme(take.network, take.pool, from, deadline, source === "coingecko-onchain-high" ? "high" : "low");
    default: {
      const r = await observe(take.network, take.pool, deadline, take.observationWindowSecs);
      if (!r.ok) return r;
      return {
        ok: true,
        obs: {
          value: r.obs.price,
          evidenceUrl: publicEvidenceUrl(take.network, take.pool, deadline, take.observationWindowSecs),
          evidenceHash: r.obs.evidenceHash,
          rawBody: r.obs.rawBody,
        },
      };
    }
  }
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

// Approved submissions from the web app's review queue. The curator key stays here: the web app
// only records the reviewer's decision, and this process opens the market.
const QUEUE_URL = process.env.VOUCHBOOK_URL;
const REVIEW_TOKEN = process.env.REVIEW_TOKEN;

interface QueuedSubmission {
  id: string;
  handle: string;
  post: string;
  quote: string;
  asset: string;
  network: string;
  pool: string;
  kind?: MarketKind;
  above: string;
  upper?: string;
  side: "yes" | "no";
  deadlineTs: number;
  challengeSecs: number;
  windowSecs: number;
}

async function openApproved() {
  if (!QUEUE_URL || !REVIEW_TOKEN) return;
  const headers = { authorization: `Bearer ${REVIEW_TOKEN}`, "content-type": "application/json" };
  const res = await fetch(`${QUEUE_URL}/api/review/queue`, { headers });
  if (!res.ok) throw new Error(`review queue HTTP ${res.status}`);
  const { submissions, cancels = [] } = (await res.json()) as { submissions: QueuedSubmission[]; cancels?: number[] };
  for (const id of cancels) {
    // An admin pulled this market during its pre-market. The registry only allows Cancelled
    // before the pre-market ends; tick() then skips it, the vault never launches, and every
    // pre-market order can be refunded 1:1 once the pre-market is over.
    let error: string | undefined;
    try {
      await curatorRegistry.methods
        .closeWithoutOutcome({ cancelled: {} })
        .accounts({ take: takePda(id), curator: curator.publicKey })
        .rpc();
      log(id, "cancelled by an admin; pre-market orders are refunded when the pre-market ends");
    } catch (e) {
      // An earlier tick may have cancelled it and then failed to report back.
      const now = await curatorRegistry.account.take.fetch(takePda(id)).catch(() => null);
      if (now && variant(now.status) === "cancelled") {
        log(id, "already cancelled on chain; reporting it");
      } else {
        error = errMsg(e);
        log(id, `cancel failed: ${error}`);
      }
    }
    const sent = await fetch(`${QUEUE_URL}/api/review/result`, { method: "POST", headers, body: JSON.stringify({ cancelled: id, error }) }).catch(() => null);
    if (!sent?.ok) log(id, `could not report the cancel back to the web app (HTTP ${sent?.status ?? "unreachable"}); retrying next tick`);
  }
  for (const s of submissions) {
    let result: { takeId: number } | { error: string };
    try {
      const t = await openTake({
        handle: s.handle,
        post: s.post,
        quote: s.quote,
        asset: s.asset,
        network: s.network,
        pool: s.pool,
        kind: s.kind,
        above: s.above,
        upper: s.upper,
        deadlineTs: s.deadlineTs,
        challengeSecs: s.challengeSecs,
        windowSecs: s.windowSecs,
        side: s.side,
        minTotal: 2,
        minLiquidity: 50_000,
      });
      out(`submission ${s.id} listed as take #${t.id}: ${t.question}`);
      result = { takeId: t.id };
    } catch (e) {
      out(`submission ${s.id} failed to open: ${errMsg(e)}`);
      result = { error: errMsg(e) };
    }
    await fetch(`${QUEUE_URL}/api/review/result`, { method: "POST", headers, body: JSON.stringify({ id: s.id, ...result }) });
  }
}

out(`keeper up: curator ${curator.publicKey}, resolver ${resolver.publicKey}, tick ${TICK_MS}ms, review queue ${QUEUE_URL ? "on" : "off"}`);
for (;;) {
  try {
    await tick();
  } catch (e) {
    out(`tick failed: ${errMsg(e)}`);
  }
  try {
    await openApproved();
  } catch (e) {
    out(`review queue failed: ${errMsg(e)}`);
  }
  await new Promise((r) => setTimeout(r, TICK_MS));
}
