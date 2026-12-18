/** 网上邻居留言板路由（按同 IP 或同 /24 / /64 网段聚合） */
import { Hono } from "hono";
import type { HonoEnv } from "../env";
import { enforceRateLimit, getClientIp } from "../lib/clientIp";
import { maskIP, neighborNet, parseIP } from "../lib/ip";

export const neighborRoutes = new Hono<HonoEnv>();

function resolveScope(req: Request, scopeParam: string | undefined, overrideIp?: string) {
  const raw = overrideIp && parseIP(overrideIp) ? overrideIp : getClientIp(req);
  const parsed = parseIP(raw) ?? parseIP("127.0.0.1")!;
  const mode = scopeParam === "ip" ? "ip" : "net";
  const scopeKey = mode === "ip" ? `ip:${parsed.text}` : `net:${neighborNet(parsed)}`;
  return {
    mode,
    scopeKey,
    subnet: neighborNet(parsed),
    masked: maskIP(parsed),
    ip: parsed.text,
  };
}

neighborRoutes.get("/api/neighbors", async (c) => {
  if (!c.env.DB) return c.json({ ok: false, error: "数据库未配置" }, 503);

  const info = resolveScope(c.req.raw, c.req.query("scope"), c.req.query("ip"));
  const rows = await c.env.DB.prepare(
    `SELECT id, ip_masked, nickname, body, created_at
     FROM neighbor_messages
     WHERE scope_key = ?
     ORDER BY id DESC
     LIMIT 60`,
  )
    .bind(info.scopeKey)
    .all<{ id: number; ip_masked: string; nickname: string; body: string; created_at: number }>();

  return c.json({
    ok: true,
    scope: info.mode,
    scopeKey: info.scopeKey,
    subnet: info.subnet,
    yourMaskedIp: info.masked,
    messages: rows.results ?? [],
  });
});

neighborRoutes.post("/api/neighbors", async (c) => {
  if (!c.env.DB) return c.json({ ok: false, error: "数据库未配置" }, 503);

  const limited = await enforceRateLimit(c, "write");
  if (limited) return limited;

  const body = await c.req
    .json<{ scope?: string; nickname?: string; body?: string }>()
    .catch(() => null);

  const nickname = (body?.nickname ?? "").trim().slice(0, 24) || "匿名邻居";
  const text = (body?.body ?? "").trim();
  if (!text || text.length > 400) {
    return c.json({ ok: false, error: "留言内容需在 1 - 400 字之间" }, 400);
  }

  const info = resolveScope(c.req.raw, body?.scope);
  const now = Math.floor(Date.now() / 1000);

  const inserted = await c.env.DB.prepare(
    `INSERT INTO neighbor_messages (scope_key, ip_masked, nickname, body, created_at)
     VALUES (?, ?, ?, ?, ?)
     RETURNING id, ip_masked, nickname, body, created_at`,
  )
    .bind(info.scopeKey, info.masked, nickname, text, now)
    .first<{ id: number; ip_masked: string; nickname: string; body: string; created_at: number }>();

  return c.json({ ok: true, scopeKey: info.scopeKey, message: inserted }, 201);
});
