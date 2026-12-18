/** 多地 Ping / Trace / MTR / DNS / HTTP 与边缘 TCP 探测路由 */
import { Hono } from "hono";
import type { HonoEnv } from "../env";
import { enforceRateLimit } from "../lib/clientIp";
import { isValidHostname, parseIP, specialRange } from "../lib/ip";
import { probeTcp } from "../services/monitor";
import {
  createMeasurement,
  getMeasurement,
  REGION_PRESETS,
  type ProbeLocation,
  type ProbeType,
} from "../sources/globalping";

export const probeRoutes = new Hono<HonoEnv>();

const VALID_TYPES = new Set<ProbeType>(["ping", "traceroute", "mtr", "dns", "http"]);

probeRoutes.get("/api/probe/presets", (c) => {
  return c.json({ ok: true, presets: REGION_PRESETS });
});

probeRoutes.post("/api/probe", async (c) => {
  const limited = await enforceRateLimit(c, "write");
  if (limited) return limited;

  const body = await c.req
    .json<{
      type?: ProbeType;
      target?: string;
      preset?: string;
      locations?: ProbeLocation[];
      port?: number;
      dnsType?: string;
    }>()
    .catch(() => null);

  const type = body?.type ?? "ping";
  const target = (body?.target ?? "").trim().replace(/^https?:\/\//i, "").split("/")[0];

  if (!VALID_TYPES.has(type)) {
    return c.json({ ok: false, error: "不支持的探测类型" }, 400);
  }
  if (!target) {
    return c.json({ ok: false, error: "请输入目标 IP 或域名" }, 400);
  }

  const parsed = parseIP(target);
  if (parsed) {
    const spec = specialRange(parsed);
    if (spec) return c.json({ ok: false, error: `禁止探测非公网地址（${spec}）` }, 400);
  } else if (!isValidHostname(target)) {
    return c.json({ ok: false, error: "目标必须是公网 IP 或有效域名" }, 400);
  }

  const presetLocs = body?.preset && REGION_PRESETS[body.preset]?.locations;
  const locations = body?.locations?.length ? body.locations.slice(0, 12) : presetLocs || REGION_PRESETS.global.locations;

  const measurementOptions: Record<string, unknown> = {};
  if (type === "ping") measurementOptions.packets = 3;
  if (type === "dns" && body?.dnsType) measurementOptions.query = { type: body.dnsType.toUpperCase() };
  if (type === "http") {
    measurementOptions.protocol = "HTTPS";
    measurementOptions.request = { method: "HEAD", path: "/" };
  }
  if ((type === "traceroute" || type === "mtr") && body?.port) {
    measurementOptions.port = Number(body.port);
  }

  try {
    const created = await createMeasurement({ type, target, locations, measurementOptions }, c.env);
    return c.json({ ok: true, id: created.id, probesCount: created.probesCount });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : "创建探测任务失败" }, 502);
  }
});

probeRoutes.get("/api/probe/:id", async (c) => {
  const id = c.req.param("id").trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
    return c.json({ ok: false, error: "无效的任务 ID" }, 400);
  }
  try {
    const data = await getMeasurement(id, c.env);
    return c.json({ ok: true, data });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : "获取探测结果失败" }, 502);
  }
});

probeRoutes.post("/api/probe/tcp", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const body = await c.req.json<{ host?: string; port?: number }>().catch(() => null);
  const host = (body?.host ?? "").trim();
  const port = Number(body?.port ?? 443);
  if (!host) return c.json({ ok: false, error: "请输入目标主机或 IP" }, 400);

  const result = await probeTcp(host, port, 4500);
  const colo = ((c.req.raw.cf as Record<string, unknown> | undefined)?.colo as string | undefined) ?? "local";
  return c.json({ ok: true, colo, host, port, result });
});
