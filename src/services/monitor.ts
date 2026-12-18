/** 全球小鸡监控服务：安全校验、TCP 握手探测（cloudflare:sockets）、D1 落库与小时汇总 */
import { connect } from "cloudflare:sockets";
import type { AppEnv } from "../env";
import { isValidHostname, parseIP, specialRange } from "../lib/ip";
import { resolveHost } from "../sources/network";

export interface ProbeTcpResult {
  ok: boolean;
  ms: number | null;
  error: string | null;
  resolvedIp: string | null;
}

const BLOCKED_PORTS = new Set([25, 465, 587]); // Cloudflare Sockets 禁止出站 SMTP

export async function validatePublicTarget(host: string, port: number): Promise<{ ip: string; host: string; port: number }> {
  const clean = host.trim().toLowerCase();
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("端口必须在 1 - 65535 之间");
  }
  if (BLOCKED_PORTS.has(port)) {
    throw new Error(`端口 ${port} 受出站策略限制，不可探测`);
  }

  const parsed = parseIP(clean);
  if (parsed) {
    const spec = specialRange(parsed);
    if (spec) throw new Error(`禁止探测非公网地址（${spec}）`);
    return { ip: parsed.text, host: parsed.text, port };
  }

  if (!isValidHostname(clean)) {
    throw new Error("主机名或 IP 格式无效");
  }
  if (clean === "localhost" || clean.endsWith(".local") || clean.endsWith(".internal")) {
    throw new Error("禁止探测内网或本地域名");
  }

  const resolved = await resolveHost(clean);
  const candidates = [...resolved.ipv4, ...resolved.ipv6];
  if (!candidates.length) {
    throw new Error("域名未能解析出有效 IP 地址");
  }
  for (const addr of candidates) {
    const p = parseIP(addr);
    if (!p) continue;
    const spec = specialRange(p);
    if (spec) throw new Error(`域名解析到非公网地址（${spec}），已拒绝探测`);
  }
  return { ip: candidates[0], host: clean, port };
}

export async function probeTcp(host: string, port: number, timeoutMs = 4500): Promise<ProbeTcpResult> {
  let target: { ip: string; host: string; port: number };
  try {
    target = await validatePublicTarget(host, port);
  } catch (e) {
    return { ok: false, ms: null, error: e instanceof Error ? e.message : "目标无效", resolvedIp: null };
  }

  const t0 = Date.now();
  let socket: Socket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  try {
    socket = connect({ hostname: target.ip, port: target.port }, { allowHalfOpen: false });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("TCP 连接超时")), timeoutMs);
    });
    await Promise.race([socket.opened, timeout]);
    const ms = Math.max(1, Date.now() - t0);
    return { ok: true, ms, error: null, resolvedIp: target.ip };
  } catch (e) {
    const rawMsg = e instanceof Error ? e.message : "连接失败";
    const msg = /Cloudflare IP|cannot connect to the specified address/i.test(rawMsg)
      ? "目标位于受限网络（如 Cloudflare 边缘 IP），无法直接建立 TCP 握手"
      : rawMsg.slice(0, 120);
    return { ok: false, ms: null, error: msg, resolvedIp: target.ip };
  } finally {
    if (timer) clearTimeout(timer);
    if (socket) {
      await socket.close().catch(() => {});
    }
  }
}

export interface MonitorRow {
  id: string;
  owner_hash: string;
  name: string;
  host: string;
  port: number;
  is_public: number;
  created_at: number;
  last_ok: number | null;
  last_ms: number | null;
  last_at: number | null;
  last_error: string | null;
}

export async function recordMonitorCheck(
  db: D1Database,
  monitorId: string,
  result: ProbeTcpResult,
  colo: string | null,
): Promise<void> {
  const ts = Math.floor(Date.now() / 1000);
  const hour = ts - (ts % 3600);
  const okNum = result.ok ? 1 : 0;
  const msVal = result.ok && result.ms !== null ? result.ms : null;

  await db.batch([
    db
      .prepare(
        "INSERT INTO monitor_checks (monitor_id, ts, ok, ms, colo, error) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(monitorId, ts, okNum, msVal, colo, result.error),
    db
      .prepare(
        `INSERT INTO monitor_hourly (monitor_id, hour, total, ok, sum_ms, min_ms, max_ms)
         VALUES (?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(monitor_id, hour) DO UPDATE SET
           total = total + 1,
           ok = ok + excluded.ok,
           sum_ms = sum_ms + excluded.sum_ms,
           min_ms = CASE
             WHEN excluded.min_ms IS NULL THEN min_ms
             WHEN min_ms IS NULL THEN excluded.min_ms
             ELSE MIN(min_ms, excluded.min_ms)
           END,
           max_ms = CASE
             WHEN excluded.max_ms IS NULL THEN max_ms
             WHEN max_ms IS NULL THEN excluded.max_ms
             ELSE MAX(max_ms, excluded.max_ms)
           END`,
      )
      .bind(monitorId, hour, okNum, msVal ?? 0, msVal, msVal),
    db
      .prepare(
        "UPDATE monitors SET last_ok = ?, last_ms = ?, last_at = ?, last_error = ? WHERE id = ?",
      )
      .bind(okNum, msVal, ts, result.error, monitorId),
  ]);
}

export async function runScheduledMonitors(env: AppEnv): Promise<{ checked: number; ok: number }> {
  if (!env.DB) return { checked: 0, ok: 0 };
  const limit = Number(env.MONITOR_LIMIT_TOTAL ?? "500") || 500;
  const rows = await env.DB.prepare(
    "SELECT id, host, port FROM monitors ORDER BY COALESCE(last_at, 0) ASC LIMIT ?",
  )
    .bind(Math.min(limit, 80))
    .all<{ id: string; host: string; port: number }>();

  const list = rows.results ?? [];
  let okCount = 0;

  // 控制并发为 8，避免瞬时打开过多 socket
  const batchSize = 8;
  for (let i = 0; i < list.length; i += batchSize) {
    const slice = list.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (m) => {
        const res = await probeTcp(m.host, m.port, 4000);
        if (res.ok) okCount++;
        await recordMonitorCheck(env.DB, m.id, res, "cron");
      }),
    );
  }
  return { checked: list.length, ok: okCount };
}

export async function pruneOldData(env: AppEnv): Promise<void> {
  if (!env.DB) return;
  const now = Math.floor(Date.now() / 1000);
  const checkCutoff = now - 7 * 86400;
  const hourlyCutoff = now - 400 * 86400;
  const obsDayCutoff = Math.floor(Date.now() / 86400000) - 35;

  await env.DB.batch([
    env.DB.prepare("DELETE FROM monitor_checks WHERE ts < ?").bind(checkCutoff),
    env.DB.prepare("DELETE FROM monitor_hourly WHERE hour < ?").bind(hourlyCutoff),
    env.DB.prepare("DELETE FROM ip_observations WHERE day < ?").bind(obsDayCutoff),
  ]);
}
