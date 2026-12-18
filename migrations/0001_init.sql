-- 监控目标
CREATE TABLE IF NOT EXISTS monitors (
  id          TEXT PRIMARY KEY,
  owner_hash  TEXT NOT NULL,           -- SHA-256(owner token)
  name        TEXT NOT NULL,
  host        TEXT NOT NULL,
  port        INTEGER NOT NULL,
  is_public   INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL,
  last_ok     INTEGER,                 -- 1/0
  last_ms     REAL,
  last_at     INTEGER,
  last_error  TEXT
);
CREATE INDEX IF NOT EXISTS idx_monitors_owner ON monitors(owner_hash);

-- 原始检测结果（保留 7 天）
CREATE TABLE IF NOT EXISTS monitor_checks (
  monitor_id  TEXT NOT NULL,
  ts          INTEGER NOT NULL,        -- unix 秒
  ok          INTEGER NOT NULL,
  ms          REAL,
  colo        TEXT,
  error       TEXT
);
CREATE INDEX IF NOT EXISTS idx_checks_monitor_ts ON monitor_checks(monitor_id, ts);

-- 小时汇总（保留 400 天，用于 30 天 / 1 年视图）
CREATE TABLE IF NOT EXISTS monitor_hourly (
  monitor_id  TEXT NOT NULL,
  hour        INTEGER NOT NULL,        -- unix 秒，整点
  total       INTEGER NOT NULL,
  ok          INTEGER NOT NULL,
  sum_ms      REAL NOT NULL DEFAULT 0,
  min_ms      REAL,
  max_ms      REAL,
  PRIMARY KEY (monitor_id, hour)
);

-- 网上邻居留言
CREATE TABLE IF NOT EXISTS neighbor_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_key   TEXT NOT NULL,           -- "ip:1.2.3.4" 或 "net:1.2.3.0/24"
  ip_masked   TEXT NOT NULL,           -- 展示用，末段打码
  nickname    TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_neighbor_scope ON neighbor_messages(scope_key, id);

-- 共享人数观测：同一 IP 在某天出现过的设备指纹（只存哈希）
CREATE TABLE IF NOT EXISTS ip_observations (
  ip          TEXT NOT NULL,
  device_hash TEXT NOT NULL,
  day         INTEGER NOT NULL,        -- unix 天
  PRIMARY KEY (ip, device_hash, day)
);
CREATE INDEX IF NOT EXISTS idx_obs_day ON ip_observations(day);
