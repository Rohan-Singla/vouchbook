// Keeper: moves every take through its lifecycle. Each tick, per take on the order-book exchange:
//
//   open, pre-market over, matcher refunded it -> registry Refunded (no money moved)
//   open, deadline + finality passed           -> observe price, record_resolution (registry derives outcome)
//   open, no valid price for MAX_WAIT_SECS     -> registry Void
//   resolved / void / refunded / cancelled     -> resolve_market on the exchange, from the registry
//   cancelled by an admin (review queue)       -> registry Cancelled during the pre-market
//
// The opening auction and live matching belong to the matcher (services/matcher). The exchange
// market is resolved from the registry's recorded outcome, so the two can never disagree, and a
// retry never re-reads prices once an outcome exists. Every step is re-derived from chain state.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { resolve } from "node:path";
import { BN } from "@anchor-lang/core";
import { type ExchangeMarket } from "@backtake/chain";
import { pg } from "@backtake/db";
import { exchangePdas, formatPrice, priceFromNumber, sourceFromChain, VOUCH_EXCHANGE_PROGRAM_ID, type MarketKind } from "@backtake/shared";
import { connection, curator, registry, resolver } from "./env";
import { exchange } from "./exchange";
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
// anyone could void a pm-AMM bet vault (24h after trading ends); kept at 20h on the exchange too.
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
const ex = exchange(curator);

// Written straight to a file: stdout through pnpm/tsx into a pipe was buffered and lost lines.
const LOG_FILE = process.env.KEEPER_LOG ?? resolve(import.meta.dirname, "../keeper.log");
const out = (line: string) => {
  console.log(line);
  appendFileSync(LOG_FILE, line + "\n");
};
const log = (id: number, msg: string) => out(`${new Date().toISOString().slice(11, 19)} take #${id} ${msg}`);
const errMsg = (e: unknown) => {
  const code = (e as { error?: { errorCode?: { code?: string; number?: number } } }).error?.errorCode;
  return code?.code ? `${code.code} (${code.number})` : String((e as Error)?.message ?? e).split("\n")[0];
};

type TakeAccount = Awaited<ReturnType<typeof curatorRegistry.account.take.fetch>>;

const phaseOf = (m: ExchangeMarket) => variant(m.phase) as "auction" | "live" | "resolved" | "void";

async function tick() {
  const now = Math.floor(Date.now() / 1000);
  const takes = await allTakes(curatorRegistry);
  if (takes.length === 0) return;

  // One batched read per tick. Takes whose market is a pm-AMM bet vault belong to the other
  // version of the app (branch master) and are skipped.
  const infos = await connection.getMultipleAccountsInfo(takes.map((t) => t.account.betVault));
  const done: number[] = [];
  for (const [i, { account: take }] of takes.entries()) {
    const info = infos[i];
    if (!info?.owner.equals(VOUCH_EXCHANGE_PROGRAM_ID)) continue;
    const id = take.id.toNumber();
    const market = ex.coder.accounts.decode("market", info.data) as ExchangeMarket;
    const status = variant(take.status);
    const settled = phaseOf(market) === "resolved" || phaseOf(market) === "void";
    if (settled) {
      done.push(id);
      continue;
    }
    if (!(await lease(id))) continue;
    try {
      if (status === "open") await stepOpen(id, take, now);
      else await resolveMarket(id, status);
      await pg()`UPDATE keeper_jobs SET last_error = NULL, attempts = 0 WHERE take_id = ${id}`;
    } catch (e) {
      log(id, `${status} step failed: ${errMsg(e)}`);
      await pg()`UPDATE keeper_jobs SET last_error = ${errMsg(e)}, attempts = attempts + 1 WHERE take_id = ${id}`;
    }
  }
  if (done.length) await pg()`UPDATE keeper_jobs SET done = true WHERE take_id IN ${pg()(done)} AND NOT done`;
}

/** Settle the exchange market from the registry's final status (anyone could; the keeper does). */
async function resolveMarket(id: number, status: string) {
  await ex.methods.resolveMarket().accountsPartial({ config: exchangePdas.config(), market: exchangePdas.market(id), take: takePda(id) }).rpc();
  log(id, `exchange market settled from registry status ${status}`);
  // The matcher drops the book of a market closed here (an admin cancel, a void).
  await pg()`UPDATE book_markets SET phase = 'closed', updated_at = now() WHERE take_id = ${id} AND phase IN ('auction', 'live')`;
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

async function stepOpen(id: number, take: TakeAccount, now: number) {
  const commitEnd = take.commitEndTs.toNumber();
  const deadline = take.deadlineTs.toNumber();
  if (now < commitEnd) return;

  // The matcher runs the opening auction; when it misses the minimum, nothing was settled and the
  // take only needs closing in the registry.
  const [book] = await pg()`SELECT phase FROM book_markets WHERE take_id = ${id}`;
  if (book?.phase === "refunded") {
    await curatorRegistry.methods.closeWithoutOutcome({ refunded: {} }).accounts({ take: takePda(id), curator: curator.publicKey }).rpc();
    log(id, "refunded: the opening auction missed the minimum, no money moved");
    await resolveMarket(id, "refunded");
    return;
  }

  if (now < deadline + FINALITY_SECS) return;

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
  const obs = await observeTake(take, source).catch((e: unknown): { ok: false; reason: string } => ({ ok: false, reason: errMsg(e) }));
  if (!obs.ok) {
    if (now > deadline + (source === "coingecko-fear-greed" ? MAX_WAIT_FEAR_GREED_SECS : MAX_WAIT_SECS)) {
      await curatorRegistry.methods
        .closeWithoutOutcome({ void: {} })
        .accounts({ take: takePda(id), curator: curator.publicKey })
        .rpc();
      log(id, `void: ${obs.reason}`);
      await resolveMarket(id, "void");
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
      await resolveMarket(id, "void");
      return;
    }
    throw e;
  }
  await forgetPages(take.pool);
  log(id, `recorded ${formatPrice(observed)} vs ${formatPrice(priceFromChain(take.threshold))}`);

  await resolveMarket(id, "resolved");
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

// Approved submissions from the review queue in Postgres. The curator key stays here: the API
// only records the reviewer's decision, and this process opens the market.
interface QueuedSubmission {
  id: string;
  submitter: string | null;
  by_creator: boolean;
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
    // before the pre-market ends; no money has moved, and the next tick settles the exchange
    // market as void. The matcher stops taking its orders once the market is void.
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
        // The creator's minimum; an opening auction that matches less is refunded.
        minTotal: s.min_total,
        minLiquidity: 50_000,
        // Listed by the post's author (proven over X login): their wallet takes the creator's cut.
        creatorWallet: s.by_creator && s.submitter ? s.submitter : undefined,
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
