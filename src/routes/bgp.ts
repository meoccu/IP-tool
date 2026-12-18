/** ASN 与 IP 前缀 / BGP 拓扑查询路由 */
import { Hono } from "hono";
import type { HonoEnv } from "../env";
import { enforceRateLimit } from "../lib/clientIp";
import { cached, settle } from "../lib/http";
import { parseASN, parseCIDR } from "../lib/ip";
import {
  peeringDbNet,
  radarAsnBotClass,
  ripeAnnouncedPrefixes,
  ripeAsnNeighbours,
  ripeAsOverview,
  ripePrefixOverview,
  ripeRirCountry,
  ripeRoutingHistory,
  ripeWhois,
} from "../sources/network";

export const bgpRoutes = new Hono<HonoEnv>();

bgpRoutes.get("/api/asn/:asn", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const asn = parseASN(c.req.param("asn"));
  if (!asn) return c.json({ ok: false, error: "请输入有效的 ASN，例如 AS16509 或 16509" }, 400);

  const { value, hit } = await cached(c.executionCtx, `asn-v1:${asn}`, 600, async () => {
    const [rOv, rPref, rNeigh, rWhois, rPdb, rRadar] = await Promise.all([
      settle("RIPEstat-AS", () => ripeAsOverview(asn)),
      settle("RIPEstat-Prefixes", () => ripeAnnouncedPrefixes(asn)),
      settle("RIPEstat-Neighbours", () => ripeAsnNeighbours(asn)),
      settle("RIPEstat-Whois", () => ripeWhois(`AS${asn}`)),
      settle("PeeringDB", () => peeringDbNet(asn)),
      settle("Cloudflare-Radar", () => radarAsnBotClass(asn, c.env)),
    ]);

    return {
      asn,
      overview: rOv.ok ? rOv.data : null,
      prefixes: rPref.ok ? rPref.data : null,
      neighbours: rNeigh.ok ? rNeigh.data : null,
      whois: rWhois.ok ? rWhois.data : null,
      peeringDb: rPdb.ok ? rPdb.data : null,
      radarBot: rRadar.ok ? rRadar.data : null,
      radarConfigured: Boolean(c.env.CF_API_TOKEN),
      sourceHealth: [rOv, rPref, rNeigh, rWhois, rPdb, rRadar].map((r) => ({
        source: r.source,
        ok: r.ok,
        ms: r.ms,
        ...(r.ok ? {} : { error: r.error, skipped: r.skipped }),
      })),
    };
  });

  return c.json({ ok: true, cached: hit, data: value });
});

bgpRoutes.get("/api/prefix", async (c) => {
  const limited = await enforceRateLimit(c, "lookup");
  if (limited) return limited;

  const q = c.req.query("q")?.trim() ?? "";
  const parsed = parseCIDR(q);
  if (!parsed) return c.json({ ok: false, error: "请输入有效的 IP 或 CIDR，例如 35.72.0.0/13" }, 400);

  const resource = q.includes("/") ? `${parsed.ip.text}/${parsed.prefix}` : parsed.ip.text;

  const { value, hit } = await cached(c.executionCtx, `prefix-v1:${resource}`, 600, async () => {
    const [rOv, rRir, rHist, rWhois] = await Promise.all([
      settle("RIPEstat-Prefix", () => ripePrefixOverview(resource)),
      settle("RIPEstat-RIR", () => ripeRirCountry(resource)),
      settle("RIPEstat-History", () => ripeRoutingHistory(resource)),
      settle("RIPEstat-Whois", () => ripeWhois(resource)),
    ]);

    return {
      resource,
      overview: rOv.ok ? rOv.data : null,
      rirCountry: rRir.ok ? rRir.data : null,
      history: rHist.ok ? rHist.data : [],
      whois: rWhois.ok ? rWhois.data : null,
      sourceHealth: [rOv, rRir, rHist, rWhois].map((r) => ({
        source: r.source,
        ok: r.ok,
        ms: r.ms,
        ...(r.ok ? {} : { error: r.error }),
      })),
    };
  });

  return c.json({ ok: true, cached: hit, data: value });
});
