import { RedisClient, SQL } from "bun";
import { createClient, type ClickHouseClient } from "@clickhouse/client";
import { Kafka, logLevel } from "kafkajs";

// Connection settings come from each service's .env; the defaults match infra/docker-compose.yml.
const env = (k: string, d: string) => process.env[k] ?? d;

let pgClient: SQL | null = null;
/** Postgres: tagged-template queries, `pg().begin(async tx => ...)` for transactions. */
export const pg = () => (pgClient ??= new SQL(env("DATABASE_URL", "postgres://vouch:vouch-local@localhost:5432/vouchbook")));

let chClient: ClickHouseClient | null = null;
export const ch = () =>
  (chClient ??= createClient({
    url: env("CLICKHOUSE_URL", "http://localhost:8123"),
    username: env("CLICKHOUSE_USER", "vouch"),
    password: env("CLICKHOUSE_PASSWORD", "vouch-local"),
    database: env("CLICKHOUSE_DB", "vouchbook"),
  }));

/** Rows from a ClickHouse query with named parameters ({name:Type} in the SQL). */
export async function chQuery<T>(query: string, params: Record<string, unknown> = {}): Promise<T[]> {
  const rs = await ch().query({ query, query_params: params, format: "JSONEachRow" });
  return rs.json<T>();
}

let redisClient: RedisClient | null = null;
/** Valkey for commands. Subscribing blocks a connection, so subscribers call `redisSubscriber()`. */
let downSince: number | null = null;
/** How long the client may stay disconnected before it is replaced. */
const REPLACE_AFTER_MS = 5000;
// After a Valkey restart Bun's client (1.3.13) can stay in "Connection has failed" for good, even
// with reconnect retries to spare (seen 2026-12-07: the projector's publishes kept failing until a
// restart). One that has been disconnected for a while is replaced on the next call. The offline
// queue stays on, so a new client's first commands wait for it to connect instead of failing;
// callers that must not wait on an outage use `withDeadline` (cache.ts).
export const redis = () => {
  if (redisClient && !redisClient.connected) {
    downSince ??= Date.now();
    if (Date.now() - downSince > REPLACE_AFTER_MS) {
      redisClient.close();
      redisClient = null;
      downSince = null;
    }
  } else downSince = null;
  return (redisClient ??= new RedisClient(env("REDIS_URL", "redis://localhost:6379"), { connectionTimeout: 2000 }));
};

export const redisSubscriber = () => new RedisClient(env("REDIS_URL", "redis://localhost:6379"));

let kafkaClient: Kafka | null = null;
export const kafka = () =>
  (kafkaClient ??= new Kafka({
    clientId: env("KAFKA_CLIENT_ID", "vouchbook"),
    brokers: env("KAFKA_BROKERS", "localhost:19092").split(","),
    logLevel: logLevel.WARN,
  }));

export * from "./cache";
export * from "./notifications";
