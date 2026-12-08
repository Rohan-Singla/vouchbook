-- Every chain event, forever. Fed straight from the Redpanda topic by the Kafka table engine.
-- Amounts are micro-units (6 decimals). ReplacingMergeTree drops a replayed event at merge time;
-- queries that must not double count use FINAL.

CREATE TABLE IF NOT EXISTS market_events (
  id             String,                  -- signature:ix_index
  signature      String,
  slot           UInt64,
  ts             DateTime,
  take_id        UInt64,
  kind           LowCardinality(String),  -- order, buy, sell, claim, refund, launch, resolve, void
  wallet         Nullable(String),
  side           LowCardinality(Nullable(String)), -- yes, no
  action         LowCardinality(Nullable(String)), -- back, fade (relative to the creator)
  usdc           Int64,                   -- paid in (+) by the wallet for order/buy; paid out for sell/claim/refund
  shares         Int64,
  yes_price      Nullable(Float64)        -- market Yes price after this event, when known
) ENGINE = ReplacingMergeTree
ORDER BY (take_id, slot, id);

CREATE TABLE IF NOT EXISTS market_events_queue (
  id String, signature String, slot UInt64, ts UInt32, takeId UInt64, kind String,
  wallet Nullable(String), side Nullable(String), action Nullable(String),
  usdc Int64, shares Int64, yesPrice Nullable(Float64)
) ENGINE = Kafka
SETTINGS kafka_broker_list = 'redpanda:9092',
         kafka_topic_list = 'chain.events',
         kafka_group_name = 'clickhouse-market-events',
         kafka_format = 'JSONEachRow',
         kafka_skip_broken_messages = 100,
         -- Write each small batch within half a second (the default waits 7.5 s), so a trade is
         -- in the ticker and activity about a second after it confirms.
         kafka_flush_interval_ms = 500;

CREATE MATERIALIZED VIEW IF NOT EXISTS market_events_mv TO market_events AS
SELECT id, signature, slot, toDateTime(ts) AS ts, takeId AS take_id, kind, wallet, side, action,
       usdc, shares, yesPrice AS yes_price
FROM market_events_queue;

-- CoinGecko candles we have read, so charts do not refetch history.
CREATE TABLE IF NOT EXISTS asset_candles (
  network  LowCardinality(String),
  pool     String,
  ts       DateTime,
  open     Float64,
  high     Float64,
  low      Float64,
  close    Float64,
  volume   Float64
) ENGINE = ReplacingMergeTree
ORDER BY (network, pool, ts);
