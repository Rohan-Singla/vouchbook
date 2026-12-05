// Applies postgres/*.sql and clickhouse/*.sql in name order, once each.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ch, pg } from "./index";

const root = join(import.meta.dir, "..");
const files = (dir: string) => readdirSync(join(root, dir)).filter((f) => f.endsWith(".sql")).sort();

await pg()`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
for (const f of files("postgres")) {
  const name = `postgres/${f}`;
  const [done] = await pg()`SELECT 1 FROM schema_migrations WHERE name = ${name}`;
  if (done) continue;
  await pg().begin(async (tx) => {
    await tx.unsafe(readFileSync(join(root, name), "utf8"));
    await tx`INSERT INTO schema_migrations (name) VALUES (${name})`;
  });
  console.log(`applied ${name}`);
}

// ClickHouse has no transactional DDL; every statement is written IF NOT EXISTS, so rerunning is safe.
for (const f of files("clickhouse")) {
  // CHAIN_EVENTS_TOPIC lets a second deployment on the same Redpanda read its own topic.
  const topic = process.env.CHAIN_EVENTS_TOPIC;
  let sql = readFileSync(join(root, "clickhouse", f), "utf8").replace(/--.*$/gm, "");
  if (topic) sql = sql.replaceAll("'chain.events'", `'${topic}'`).replaceAll("'clickhouse-market-events'", `'clickhouse-market-events-${topic}'`);
  for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) await ch().command({ query: stmt });
  console.log(`applied clickhouse/${f}`);
}
process.exit(0);
