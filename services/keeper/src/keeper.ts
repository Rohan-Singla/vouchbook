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
import { hostname } from "node:os";
import { resolve } from "node:path";
import { BN } from "@anchor-lang/core";
import type { PublicKey } from "@solana/web3.js";
import { betOddsBps, mapAnchorError, type BetVaultAccount, type MarketAccount } from "@pm-amm/sdk";
import { pg } from "@backtake/db";
import { formatPrice, priceFromNumber, sourceFromChain, stopFromChain, MIN_LIVE_SECS_AT_LAUNCH, PM_AMM_PROGRAM_ID, type MarketKind } from "@backtake/shared";
import { connection, curator, pmAmm, registry, resolver } from "./env";
import { forgetPages, observe, observeExtreme, observeFearGreed, observeRelative, observeTrade, publicEvidenceUrl, type TakeObserveResult } from "./price-source";
import { openTake } from "./open-take";
import * as house from "./house";
import { allTakes, configPda, priceFromChain, priceToChain, takePda, variant } from "./registry";

const TICK_MS = Number(process.env.TICK_MS ?? 15_000);
/** Wait this long after the deadline so the last candle in the window is final. */
const FINALITY_SECS = 90;
/** Trades wait longer: their answer can rest on the last minute's candle being complete. */
const TRADE_WAIT_SECS = 600;
/** Give up on a price after this long and void the take. */
const MAX_WAIT_SECS = 6 * 3600;
// CoinGecko publishes a day's Fear & Greed value some time the next day (at 12:00 UTC on Dec 5 the
// newest point was Dec 4's, i.e. within 12h of that market's deadline). The wait must end before
// anyone may void the bet vault (voidGraceSecs, 24h after trading ends, which is deadline - 1h
// for these markets), so it stops at 20h.
const MAX_WAIT_FEAR_GREED_SECS = 20 * 3600;
const EVIDENCE_DIR = resolve(import.meta.dirname, "../evidence");
// Identifies this process in keeper_jobs leases, so several keepers can run side by side, even on one
// host. A restart frees what its dead predecessor on this host held (releaseDeadLeases). Where
// hostnames or pids repeat across machines (containers that are all pid 1, cloned VMs), set a unique
// KEEPER_ID per keeper. Its owners carry an "id:" prefix so they can never look like a hostname, and
// nothing releases them early: liveness cannot be checked across machines, so a restart under a
// KEEPER_ID waits out LEASE_SECS rather than risk two processes stepping one market.
const KEEPER_ID = process.env.KEEPER_ID;
const OWNER = KEEPER_ID ? `id:${KEEPER_ID}:${process.pid}` : `${hostname()}:${process.pid}`;
// A lease is renewed only when the sequential tick reaches its market again, which can take a whole
// tick of devnet transactions plus TICK_MS, so it needs a wide margin.
const LEASE_SECS = 120;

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
  // A take on the order-book exchange (branch `orderbook`) has no bet vault; this keeper skips it.
  const vaultInfos = await connection.getMultipleAccountsInfo(takes.map((t) => t.account.betVault));
  const vaults = vaultInfos.map((info) =>
    info?.owner.equals(PM_AMM_PROGRAM_ID) ? (amm.program.coder.accounts.decode("betVault", info.data) as BetVaultAccount) : null,
  );
  const launched = vaults.filter((v): v is BetVaultAccount => !!v?.launched).map((v) => v.market);
  const markets = launched.length ? ((await amm.program.account.market.fetchMultiple(launched)) as (MarketAccount | null)[]) : [];
  const marketBy = new Map(launched.map((k, i) => [k.toBase58(), markets[i]]));

  // Off the tick's path: a faucet that hangs must not hold up resolving and launching markets.
  void house.topUp(out).catch((e) => out(`house top-up failed: ${errMsg(e)}`));
  // Markets where the house still has money to claim back, whether or not the market is finished.
  const houseOpen = new Map<number, { attempts: number; tried: number }>(
    (await pg()`SELECT take_id, attempts, extract(epoch FROM tried_at)::bigint AS tried FROM house_seeds WHERE settled_at IS NULL`).map((r: any) => [
      Number(r.take_id),
      { attempts: Number(r.attempts), tried: Number(r.tried) },
    ]),
  );

  const done: number[] = [];
  for (const [i, { account: take }] of takes.entries()) {
    const id = take.id.toNumber();
    const vault = vaults[i];
    const status = variant(take.status);
    const seeded = houseOpen.get(id);
    if (vault && seeded && house.settleable(take as never, vault, now) && (await lease(id)))
      await house.settle(id, take as never, vault, seeded, now, (m) => log(id, m)).catch((e) => log(id, `house settle failed: ${errMsg(e)}`));
    if (!vault || finished(status, vault)) {
      if (vault) done.push(id);
      continue;
    }
    // Another keeper holding this market's lease is working on it; skip it this tick.
    if (!(await lease(id))) continue;
    const market = vault.launched ? (marketBy.get(vault.market.toBase58()) ?? null) : null;
    try {
      if (status === "open") await stepOpen(id, take, vault, market, now);
      else if (status === "resolved") await stepResolved(id, take, vault, market);
      else if (status === "void") await stepVoid(id, take.betVault, vault, market, now);
      await pg()`UPDATE keeper_jobs SET last_error = NULL, attempts = 0 WHERE take_id = ${id}`;
    } catch (e) {
      log(id, `${status} step failed: ${errMsg(e)}`);
      await pg()`UPDATE keeper_jobs SET last_error = ${errMsg(e)}, attempts = attempts + 1 WHERE take_id = ${id}`;
    }
  }
  if (done.length) await pg()`UPDATE keeper_jobs SET done = true WHERE take_id IN ${pg()(done)} AND NOT done`;
}

/**
 * Takes (or renews) this process's lease on a market's job row; false while another keeper holds
 * it. The lease is kept, not released, after a step: another keeper acting on the snapshot it read
 * earlier in its own tick would repeat the step on stale state. The owner renews it every tick, so
 * a market moves to another keeper only when its owner stops for LEASE_SECS.
 */
async function lease(id: number) {
  const rows = await pg()`
    INSERT INTO keeper_jobs (take_id, lease_owner, lease_until) VALUES (${id}, ${OWNER}, now() + make_interval(secs => ${LEASE_SECS}))
    ON CONFLICT (take_id) DO UPDATE SET lease_owner = EXCLUDED.lease_owner, lease_until = EXCLUDED.lease_until, done = false
    WHERE keeper_jobs.lease_until IS NULL OR keeper_jobs.lease_until < now() OR keeper_jobs.lease_owner = ${OWNER}
    RETURNING take_id`;
  return rows.length > 0;
}

async function stepOpen(id: number, take: TakeAccount, vault: BetVaultAccount, market: MarketAccount | null, now: number) {
  const commitEnd = take.commitEndTs.toNumber();
  const deadline = take.deadlineTs.toNumber();

  if (!vault.launched) {
    if (now < commitEnd) {
      await house.seed(id, take as never, vault, now, (m) => log(id, m)).catch((e) => log(id, `house seed failed: ${errMsg(e)}`));
      return;
    }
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
  if (now > deadline + 600) {
    const [due] = await pg()`
      UPDATE keeper_jobs SET last_observe_at = now() WHERE take_id = ${id}
        AND (last_observe_at IS NULL OR last_observe_at < now() - interval '60 seconds') RETURNING 1`;
    if (!due) return;
  }
  // A network or parse error counts as "no price yet", so it still reaches the void path below.
  // CoinGecko's aggregated coin prices land a few minutes late; give them five.
  const source = sourceFromChain(take.priceSource);
  if (source === "coingecko-relative" && now < deadline + 300) return;
  // A trade can rest on the deadline's last minute (or on neither level trading), and CoinGecko can
  // publish that minute late or still be filling it in. Earlier minutes are settled, so waiting only
  // delays the record; it also keeps a long trade's many candle pages from being re-read each tick.
  if ((source === "coingecko-onchain-first-high" || source === "coingecko-onchain-first-low") && now < deadline + TRADE_WAIT_SECS) return;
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
  await forgetPages(take.pool);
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
    case "coingecko-onchain-first-high":
    case "coingecko-onchain-first-low": {
      const stop = stopFromChain(take.priceSource);
      if (!stop) return { ok: false, reason: "the trade has no stop on chain" };
      const side = source === "coingecko-onchain-first-high" ? "long" : "short";
      return observeTrade(take.network, take.pool, from, deadline, side, priceFromChain(take.threshold), stop);
    }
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

// Approved submissions from the review queue in Postgres. The curator key stays here: the API
// only records the reviewer's decision, and this process opens the market.
interface QueuedSubmission {
  id: string;
  handle: string;
  post: string;
  quote: string;
  asset: string;
  network: string;
  pool: string;
  kind: MarketKind;
  above: string;
  upper: string | null;
  side: "yes" | "no";
  deadline_ts: string;
  challenge_secs: number;
  window_secs: number;
  min_total: number;
}

const INTERRUPTED = "the keeper stopped while opening this; check the markets list before approving it again";

async function openApproved() {
  await pg()`INSERT INTO keeper_heartbeat (id, seen_at) VALUES (1, now()) ON CONFLICT (id) DO UPDATE SET seen_at = now()`;

  const cancels = await pg()`SELECT take_id FROM market_cancels WHERE status = 'pending'`;
  for (const { take_id } of cancels) {
    const id = Number(take_id);
    // An admin pulled this market during its pre-market. The registry only allows Cancelled
    // before the pre-market ends; tick() then skips it, the vault never launches, and every
    // pre-market order can be refunded 1:1 once the pre-market is over.
    let error: string | null = null;
    try {
      await curatorRegistry.methods
        .closeWithoutOutcome({ cancelled: {} })
        .accounts({ take: takePda(id), curator: curator.publicKey })
        .rpc();
      log(id, "cancelled by an admin; pre-market orders are refunded when the pre-market ends");
    } catch (e) {
      // An earlier tick may have cancelled it and then failed to record that.
      const now = await curatorRegistry.account.take.fetch(takePda(id)).catch(() => null);
      if (now && variant(now.status) === "cancelled") {
        log(id, "already cancelled on chain; recording it");
      } else {
        error = errMsg(e);
        log(id, `cancel failed: ${error}`);
      }
    }
    await pg()`UPDATE market_cancels SET status = ${error ? "failed" : "done"}, error = ${error} WHERE take_id = ${id} AND status = 'pending'`;
  }

  // Claim before opening: the row leaves "approved" in the same statement that locks it, so a
  // second keeper cannot pick it up, and a crash mid-open leaves it marked rather than re-opened.
  const claimed = (await pg()`
    UPDATE submissions SET status = 'failed', error = ${INTERRUPTED}
    WHERE id IN (SELECT id FROM submissions WHERE status = 'approved' ORDER BY created_at LIMIT 5 FOR UPDATE SKIP LOCKED)
    RETURNING *`) as QueuedSubmission[];
  for (const s of claimed) {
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
        upper: s.upper ?? undefined,
        deadlineTs: Number(s.deadline_ts),
        challengeSecs: s.challenge_secs,
        windowSecs: s.window_secs,
        side: s.side,
        // The creator's minimum; below it the vault cannot launch and everyone is refunded.
        minTotal: s.min_total,
        minLiquidity: 50_000,
      });
      out(`submission ${s.id} listed as take #${t.id}: ${t.question}`);
      await pg()`UPDATE submissions SET status = 'listed', take_id = ${t.id}, error = NULL WHERE id = ${s.id}`;
    } catch (e) {
      out(`submission ${s.id} failed to open: ${errMsg(e)}`);
      await pg()`UPDATE submissions SET error = ${errMsg(e).slice(0, 300)} WHERE id = ${s.id}`;
    }
  }
}

/**
 * Leases held by keepers on this host whose process is gone (a restart): released, so this keeper
 * does not wait out LEASE_SECS on its own markets. Only same-host pids can be checked for life, so
 * KEEPER_ID keepers release nothing (see OWNER). Other keepers' leases are never touched.
 */
async function releaseDeadLeases() {
  if (KEEPER_ID) return;
  const host = `${hostname()}:`;
  const rows = await pg()`
    SELECT DISTINCT lease_owner FROM keeper_jobs
    WHERE lease_until > now() AND (starts_with(lease_owner, ${host}) OR lease_owner = ${hostname()})`;
  const dead = rows
    .map((r: { lease_owner: string }) => r.lease_owner)
    .filter((owner: string) => {
      // A bare hostname is an owner from before leases carried the pid; nothing uses it any more.
      if (owner === hostname()) return true;
      const pid = Number(owner.slice(host.length));
      if (!Number.isInteger(pid) || pid === process.pid) return false;
      try {
        process.kill(pid, 0);
        return false;
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === "ESRCH";
      }
    });
  if (dead.length) {
    await pg()`UPDATE keeper_jobs SET lease_until = NULL WHERE lease_owner IN ${pg()(dead)}`;
    out(`released leases of stopped keepers: ${dead.join(", ")}`);
  }
}

out(`keeper up: curator ${curator.publicKey}, resolver ${resolver.publicKey}, tick ${TICK_MS}ms, owner ${OWNER}`);
await releaseDeadLeases().catch((e) => out(`could not release old leases: ${(e as Error).message}`));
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
