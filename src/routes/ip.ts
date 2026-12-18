/** IP 查询、批量查询、rDNS、Cloudflare 边缘检测、快捷纯文本与 SVG 卡片路由 */
import { Hono } from "hono";
import type { HonoEnv } from "../env";
import { enforceRateLimit, getClientIp, isLocalDevIp } from "../lib/clientIp";
import { isValidHostname, parseIP } from "../lib/ip";
import { renderIpCardSvg } from "../services/cardSvg";
import {
  extractCfGeo,
  lookupBatchAbstract,
  lookupFullIp,
  recordDeviceObservation,
} from "../services/ipLookup";
import { lookupPTR, resolveHost } from "../sources/network";

export const ipRoutes = new Hono<HonoEnv>();

/** 获取当前访客完整 IP 报告（本地开发若为 127.0.0.1 可用 ?ip= 覆盖，或自动回退示例查询提示） */
ipRoutes.get("/api/me", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const clientIp = getClientIp(c.req.raw);
  const override = c.req.query("ip")?.trim();
  const deviceHash = c.req.query("device")?.trim();
  const cf = c.req.raw.cf as IncomingRequestCfProperties | undefined;

  let targetIp = clientIp;
  let localFallback = false;
  if (override && parseIP(override)) {
    targetIp = parseIP(override)!.text;
  } else if (isLocalDevIp(clientIp)) {
    // 本地 wrangler dev 下 127.0.0.1 没有真实公网 IP，标注 localDev 供前端提示并可自动通过外网回显
    localFallback = true;
  }

  if (deviceHash && !isLocalDevIp(targetIp)) {
    c.executionCtx.waitUntil(recordDeviceObservation(c.env.DB, targetIp, deviceHash));
  }

  const cfGeo = !override && !localFallback ? extractCfGeo(cf) : null;
  const report = await lookupFullIp(targetIp, c.env, c.executionCtx, { cfGeo });

  return c.json({
    ok: true,
    visitorIp: clientIp,
    localDev: localFallback,
    data: report,
  });
});

/** 查询任意 IPv4 / IPv6 或域名 */
ipRoutes.get("/api/ip/:target", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const raw = decodeURIComponent(c.req.param("target")).trim();
  let ipStr = raw;
  let resolvedFrom: { host: string; ipv4: string[]; ipv6: string[] } | null = null;

  if (!parseIP(raw)) {
    if (!isValidHostname(raw)) {
      return c.json({ ok: false, error: "请输入有效的 IPv4、IPv6 地址或域名" }, 400);
    }
    const dns = await resolveHost(raw);
    const first = dns.ipv4[0] ?? dns.ipv6[0];
    if (!first) {
      return c.json({ ok: false, error: `域名 ${raw} 未解析到 A / AAAA 记录` }, 404);
    }
    ipStr = first;
    resolvedFrom = { host: raw, ipv4: dns.ipv4, ipv6: dns.ipv6 };
  }

  const bypass = c.req.query("refresh") === "1";
  const report = await lookupFullIp(ipStr, c.env, c.executionCtx, { bypassCache: bypass });
  return c.json({ ok: true, resolvedFrom, data: report });
});

/** 批量 IP 摘要查询（最多 50 条） */
ipRoutes.post("/api/ip/batch", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const body = await c.req.json<{ ips?: string[]; IPs?: string[] }>().catch(() => null);
  const rawList = body?.ips ?? body?.IPs;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return c.json({ ok: false, error: "请提供非空的 ips 数组" }, 400);
  }
  const clean = rawList.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 50);
  const results = await lookupBatchAbstract(clean);
  return c.json({ ok: true, count: results.length, data: results });
});

/** 批量 rDNS 反向解析（最多 50 条） */
ipRoutes.post("/api/rdns/batch", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const body = await c.req.json<{ ips?: string[] }>().catch(() => null);
  if (!Array.isArray(body?.ips) || body.ips.length === 0) {
    return c.json({ ok: false, error: "请提供非空的 ips 数组" }, 400);
  }
  const list = body.ips.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 50);
  const data = await Promise.all(
    list.map(async (raw) => {
      const p = parseIP(raw);
      if (!p) return { ip: raw, ok: false, ptr: [] as string[], error: "IP 格式无效" };
      try {
        const ptr = await lookupPTR(p.text);
        return { ip: p.text, ok: true, ptr };
      } catch (e) {
        return { ip: p.text, ok: false, ptr: [] as string[], error: e instanceof Error ? e.message : "查询失败" };
      }
    }),
  );
  return c.json({ ok: true, count: data.length, data });
});

/** Cloudflare 边缘连接视角（TLS / HTTP / Colo / RTT / 请求头摘要） */
ipRoutes.get("/api/env/cf", (c) => {
  const req = c.req.raw;
  const cf = (req.cf ?? {}) as Record<string, unknown>;
  const ip = getClientIp(req);
  const headers: Record<string, string> = {};
  for (const k of [
    "user-agent",
    "accept-language",
    "sec-ch-ua",
    "sec-ch-ua-platform",
    "sec-ch-ua-mobile",
    "cf-ipcountry",
    "cf-ray",
    "x-forwarded-proto",
  ]) {
    const v = req.headers.get(k);
    if (v) headers[k] = v;
  }

  return c.json({
    ok: true,
    data: {
      ip,
      colo: cf.colo ?? null,
      httpProtocol: cf.httpProtocol ?? null,
      tlsVersion: cf.tlsVersion ?? null,
      tlsCipher: cf.tlsCipher ?? null,
      clientTcpRtt: cf.clientTcpRtt ?? null,
      asn: cf.asn ?? null,
      asOrganization: cf.asOrganization ?? null,
      country: cf.country ?? null,
      region: cf.region ?? null,
      city: cf.city ?? null,
      timezone: cf.timezone ?? null,
      latitude: cf.latitude ?? null,
      longitude: cf.longitude ?? null,
      isEUCountry: cf.isEUCountry ?? null,
      headers,
      turnstileSiteKey: c.env.TURNSTILE_SITEKEY ?? null,
      serverTime: new Date().toISOString(),
    },
  });
});

/** 可选 Turnstile 验证延迟测试 */
ipRoutes.post("/api/turnstile/verify", async (c) => {
  if (!c.env.TURNSTILE_SECRET) {
    return c.json({ ok: false, error: "服务端未配置 TURNSTILE_SECRET" }, 501);
  }
  const body = await c.req.json<{ token?: string }>().catch(() => null);
  if (!body?.token) return c.json({ ok: false, error: "缺少 token" }, 400);

  const form = new FormData();
  form.append("secret", c.env.TURNSTILE_SECRET);
  form.append("response", body.token);
  form.append("remoteip", getClientIp(c.req.raw));

  const t0 = Date.now();
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
  });
  const data = await res.json();
  return c.json({ ok: true, ms: Date.now() - t0, result: data });
});

/* ---------------- 快捷端点：/ip, /geo, /json, /card.svg ---------------- */

ipRoutes.get("/ip", (c) => {
  const ip = getClientIp(c.req.raw);
  return c.text(`${ip}\n`, 200, { "cache-control": "no-store" });
});

ipRoutes.get("/geo", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const target = c.req.query("ip")?.trim() || getClientIp(c.req.raw);
  const parsed = parseIP(target);
  if (!parsed) return c.text("invalid ip\n", 400);

  const report = await lookupFullIp(parsed.text, c.env, c.executionCtx);
  const loc = [report.geo.country || report.geo.country_code, report.geo.region, report.geo.city]
    .filter(Boolean)
    .join(" ");
  const lines = [
    report.ip,
    loc || "未知",
    report.network.asn ? `AS${report.network.asn} ${report.network.org ?? ""}`.trim() : report.network.org ?? "未知",
    `${report.risk.usageType} | ${report.risk.nativeLabel} | 风控 ${report.risk.score}% (${report.risk.grade})`,
  ];
  return c.text(lines.join("\n") + "\n", 200, { "cache-control": "public, max-age=60" });
});

ipRoutes.get("/json", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const target = c.req.query("ip")?.trim() || getClientIp(c.req.raw);
  const parsed = parseIP(target);
  if (!parsed) return c.json({ ok: false, error: "无效的 IP 地址" }, 400);

  const report = await lookupFullIp(parsed.text, c.env, c.executionCtx);
  return c.json(report, 200, { "cache-control": "public, max-age=60" });
});

ipRoutes.get("/card.svg", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const target = c.req.query("ip")?.trim() || getClientIp(c.req.raw);
  const theme = c.req.query("theme") === "dark" ? "dark" : "light";
  const parsed = parseIP(target);
  if (!parsed) return c.text("invalid ip", 400);

  const report = await lookupFullIp(parsed.text, c.env, c.executionCtx);
  const svg = renderIpCardSvg(report, theme);
  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": c.req.query("ip") ? "public, max-age=300" : "no-store",
    },
  });
});
