/** 全球小鸡监控路由：节点列表、创建、删除、立即检测、24h/5d/30d/1y 历史趋势 */
import { Hono } from "hono";
import type { HonoEnv } from "../env";
import { enforceRateLimit } from "../lib/clientIp";
import { safeEqualHex, sha256Hex } from "../lib/http";
import {
  probeTcp,
  recordMonitorCheck,
  validatePublicTarget,
  type MonitorRow,
} from "../services/monitor";

export const monitorRoutes = new Hono<HonoEnv>();

async function ownerHashFromHeader(req: Request): Promise<string | null> {
  const token = req.headers.get("x-owner-token")?.trim();
  if (!token || token.length < 8) return null;
  return sha256Hex(`netwof-owner:${token}`);
}

function publicView(m: MonitorRow, owned: boolean) {
  return {
    id: m.id,
    name: m.name,
    host: m.host,
    port: m.port,
    isPublic: m.is_public === 1,
    owned,
    createdAt: m.created_at,
    lastOk: m.last_ok === null ? null : m.last_ok === 1,
    lastMs: m.last_ms,
    lastAt: m.last_at,
    lastError: m.last_error,
  };
}

monitorRoutes.get("/api/monitors", async (c) => {
  if (!c.env.DB) return c.json({ ok: false, error: "数据库未配置" }, 503);

  const ownerHash = await ownerHashFromHeader(c.req.raw);
  const mineOnly = c.req.query("mine") === "1";

  let rows: MonitorRow[] = [];
  if (mineOnly) {
    if (!ownerHash) return c.json({ ok: true, data: [] });
    const r = await c.env.DB.prepare(
      "SELECT * FROM monitors WHERE owner_hash = ? ORDER BY created_at DESC LIMIT 100",
    )
      .bind(ownerHash)
      .all<MonitorRow>();
    rows = r.results ?? [];
  } else if (ownerHash) {
    const r = await c.env.DB.prepare(
      "SELECT * FROM monitors WHERE is_public = 1 OR owner_hash = ? ORDER BY created_at DESC LIMIT 100",
    )
      .bind(ownerHash)
      .all<MonitorRow>();
    rows = r.results ?? [];
  } else {
    const r = await c.env.DB.prepare(
      "SELECT * FROM monitors WHERE is_public = 1 ORDER BY created_at DESC LIMIT 100",
    ).all<MonitorRow>();
    rows = r.results ?? [];
  }

  return c.json({
    ok: true,
    data: rows.map((m) => publicView(m, Boolean(ownerHash && safeEqualHex(m.owner_hash, ownerHash)))),
  });
});

monitorRoutes.post("/api/monitors", async (c) => {
  if (!c.env.DB) return c.json({ ok: false, error: "数据库未配置" }, 503);

  const limited = await enforceRateLimit(c, "write");
  if (limited) return limited;

  const ownerHash = await ownerHashFromHeader(c.req.raw);
  if (!ownerHash) {
    return c.json({ ok: false, error: "缺少管理令牌（X-Owner-Token）" }, 400);
  }

  const body = await c.req
    .json<{ name?: string; host?: string; port?: number; isPublic?: boolean }>()
    .catch(() => null);

  const name = (body?.name ?? "").trim().slice(0, 48);
  const host = (body?.host ?? "").trim();
  const port = Number(body?.port ?? 443);
  const isPublic = body?.isPublic === false ? 0 : 1;

  if (!name) return c.json({ ok: false, error: "请输入监控名称" }, 400);

  let target: { ip: string; host: string; port: number };
  try {
    target = await validatePublicTarget(host, port);
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : "目标无效" }, 400);
  }

  const limitPerOwner = Number(c.env.MONITOR_LIMIT_PER_OWNER ?? "20") || 20;
  const limitTotal = Number(c.env.MONITOR_LIMIT_TOTAL ?? "500") || 500;

  const [ownCnt, totCnt] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) AS cnt FROM monitors WHERE owner_hash = ?")
      .bind(ownerHash)
      .first<{ cnt: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS cnt FROM monitors").first<{ cnt: number }>(),
  ]);

  if (Number(ownCnt?.cnt ?? 0) >= limitPerOwner) {
    return c.json({ ok: false, error: `单个令牌最多创建 ${limitPerOwner} 个监控项` }, 400);
  }
  if (Number(totCnt?.cnt ?? 0) >= limitTotal) {
    return c.json({ ok: false, error: "全局监控容量已达上限" }, 400);
  }

  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const now = Math.floor(Date.now() / 1000);

  await c.env.DB.prepare(
    "INSERT INTO monitors (id, owner_hash, name, host, port, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, ownerHash, name, target.host, target.port, isPublic, now)
    .run();

  // 立即执行一次首检
  const probe = await probeTcp(target.host, target.port, 4000);
  const colo = ((c.req.raw.cf as Record<string, unknown> | undefined)?.colo as string | undefined) ?? "local";
  await recordMonitorCheck(c.env.DB, id, probe, colo);

  const row = await c.env.DB.prepare("SELECT * FROM monitors WHERE id = ?").bind(id).first<MonitorRow>();
  return c.json({ ok: true, data: row ? publicView(row, true) : null }, 201);
});

monitorRoutes.get("/api/monitors/:id", async (c) => {
  if (!c.env.DB) return c.json({ ok: false, error: "数据库未配置" }, 503);

  const id = c.req.param("id").trim();
  const range = c.req.query("range") ?? "24h";
  const ownerHash = await ownerHashFromHeader(c.req.raw);

  const row = await c.env.DB.prepare("SELECT * FROM monitors WHERE id = ?").bind(id).first<MonitorRow>();
  if (!row) return c.json({ ok: false, error: "监控项不存在" }, 404);

  const owned = Boolean(ownerHash && safeEqualHex(row.owner_hash, ownerHash));
  if (row.is_public !== 1 && !owned) {
    return c.json({ ok: false, error: "无权查看该私有监控" }, 403);
  }

  const now = Math.floor(Date.now() / 1000);
  let series: { ts: number; uptime: number; avgMs: number | null; minMs: number | null; maxMs: number | null; count: number }[] = [];

  if (range === "24h" || range === "5d") {
    const since = now - (range === "5d" ? 5 * 86400 : 86400);
    const checks = await c.env.DB.prepare(
      "SELECT ts, ok, ms FROM monitor_checks WHERE monitor_id = ? AND ts >= ? ORDER BY ts ASC LIMIT 1500",
    )
      .bind(id, since)
      .all<{ ts: number; ok: number; ms: number | null }>();

    series = (checks.results ?? []).map((r) => ({
      ts: r.ts,
      uptime: r.ok === 1 ? 100 : 0,
      avgMs: r.ms,
      minMs: r.ms,
      maxMs: r.ms,
      count: 1,
    }));
  } else {
    const days = range === "1y" ? 365 : 30;
    const since = now - days * 86400;
    const hourly = await c.env.DB.prepare(
      "SELECT hour, total, ok, sum_ms, min_ms, max_ms FROM monitor_hourly WHERE monitor_id = ? AND hour >= ? ORDER BY hour ASC",
    )
      .bind(id, since)
      .all<{ hour: number; total: number; ok: number; sum_ms: number; min_ms: number | null; max_ms: number | null }>();

    series = (hourly.results ?? []).map((r) => ({
      ts: r.hour,
      uptime: r.total > 0 ? Number(((r.ok / r.total) * 100).toFixed(2)) : 0,
      avgMs: r.ok > 0 ? Number((r.sum_ms / r.ok).toFixed(1)) : null,
      minMs: r.min_ms,
      maxMs: r.max_ms,
      count: r.total,
    }));
  }

  const totalCount = series.reduce((a, b) => a + b.count, 0);
  const weightedOk = series.reduce((a, b) => a + (b.uptime / 100) * b.count, 0);
  const validMs = series.map((s) => s.avgMs).filter((x): x is number => x !== null);
  const avgMs = validMs.length ? Number((validMs.reduce((a, b) => a + b, 0) / validMs.length).toFixed(1)) : null;

  return c.json({
    ok: true,
    range,
    monitor: publicView(row, owned),
    summary: {
      samples: totalCount,
      uptimePct: totalCount > 0 ? Number(((weightedOk / totalCount) * 100).toFixed(2)) : null,
      avgMs,
      minMs: validMs.length ? Math.min(...validMs) : null,
      maxMs: validMs.length ? Math.max(...validMs) : null,
    },
    series,
  });
});

monitorRoutes.post("/api/monitors/:id/check", async (c) => {
  if (!c.env.DB) return c.json({ ok: false, error: "数据库未配置" }, 503);

  const limited = await enforceRateLimit(c, "write");
  if (limited) return limited;

  const id = c.req.param("id").trim();
  const ownerHash = await ownerHashFromHeader(c.req.raw);
  const row = await c.env.DB.prepare("SELECT * FROM monitors WHERE id = ?").bind(id).first<MonitorRow>();
  if (!row) return c.json({ ok: false, error: "监控项不存在" }, 404);

  const owned = Boolean(ownerHash && safeEqualHex(row.owner_hash, ownerHash));
  if (row.is_public !== 1 && !owned) {
    return c.json({ ok: false, error: "无权操作该监控" }, 403);
  }

  const probe = await probeTcp(row.host, row.port, 4500);
  const colo = ((c.req.raw.cf as Record<string, unknown> | undefined)?.colo as string | undefined) ?? "local";
  await recordMonitorCheck(c.env.DB, id, probe, colo);

  return c.json({ ok: true, result: probe });
});

monitorRoutes.delete("/api/monitors/:id", async (c) => {
  if (!c.env.DB) return c.json({ ok: false, error: "数据库未配置" }, 503);

  const id = c.req.param("id").trim();
  const ownerHash = await ownerHashFromHeader(c.req.raw);
  if (!ownerHash) return c.json({ ok: false, error: "缺少管理令牌" }, 401);

  const row = await c.env.DB.prepare("SELECT owner_hash FROM monitors WHERE id = ?").bind(id).first<{ owner_hash: string }>();
  if (!row) return c.json({ ok: false, error: "监控项不存在" }, 404);
  if (!safeEqualHex(row.owner_hash, ownerHash)) {
    return c.json({ ok: false, error: "管理令牌不匹配，无法删除" }, 403);
  }

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM monitor_checks WHERE monitor_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM monitor_hourly WHERE monitor_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM monitors WHERE id = ?").bind(id),
  ]);

  return c.json({ ok: true });
});
