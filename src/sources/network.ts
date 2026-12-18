/** 网络拓扑、注册信息、DNS/DNSBL、Tor、AbuseIPDB、Cloudflare Radar 数据源 */
import type { AppEnv } from "../env";
import { fetchJson, fetchText, UpstreamError } from "../lib/http";
import { dnsblLabel, parseIP, reverseName } from "../lib/ip";

const RIPE = "https://stat.ripe.net/data";

/* ---------------- RIPEstat ---------------- */

export interface RipeRirCountry {
  country: string | null;
  resource: string | null;
}

export async function ripeRirCountry(ip: string): Promise<RipeRirCountry> {
  try {
    const r = await fetchJson<{
      data?: { located_resources?: { resource?: string; location?: string }[] };
    }>("RIPEstat-RIR", `${RIPE}/rir-stats-country/data.json?resource=${encodeURIComponent(ip)}&sourceapp=netwof`, {
      cacheTtl: 86400,
      timeoutMs: 2000,
    });
    const first = r.data?.located_resources?.[0];
    if (first?.location) {
      return { country: first.location.toUpperCase(), resource: first.resource ?? null };
    }
  } catch {
    // 回退到 RDAP 权威注册库查询注册国与前缀
  }
  const rdap = await fetchJson<{
    country?: string;
    cidr0_cidrs?: { v4prefix?: string; v6prefix?: string; length?: number }[];
  }>("RDAP", `https://rdap.org/ip/${encodeURIComponent(ip)}`, {
    cacheTtl: 86400,
    timeoutMs: 1800,
  });
  const c0 = rdap.cidr0_cidrs?.[0];
  const prefix = c0 ? `${c0.v4prefix ?? c0.v6prefix ?? ""}/${c0.length ?? ""}` : null;
  return {
    country: rdap.country ? rdap.country.toUpperCase() : null,
    resource: prefix && !prefix.startsWith("/") ? prefix : null,
  };
}

export interface RipePrefixOverview {
  prefix: string | null;
  announced: boolean;
  asns: { asn: number; holder: string }[];
  block: { resource: string; desc: string; name: string } | null;
}

export async function ripePrefixOverview(resource: string): Promise<RipePrefixOverview> {
  const r = await fetchJson<{
    data?: {
      resource?: string;
      announced?: boolean;
      asns?: { asn: number; holder: string }[];
      block?: { resource: string; desc: string; name: string };
    };
  }>("RIPEstat-Prefix", `${RIPE}/prefix-overview/data.json?resource=${encodeURIComponent(resource)}&sourceapp=netwof`, {
    cacheTtl: 3600,
    timeoutMs: 2200,
  });
  return {
    prefix: r.data?.resource ?? null,
    announced: Boolean(r.data?.announced),
    asns: r.data?.asns ?? [],
    block: r.data?.block ?? null,
  };
}

export interface RipeAsOverview {
  asn: number;
  holder: string | null;
  announced: boolean;
  block: { resource: string; desc: string; name: string } | null;
}

export async function ripeAsOverview(asn: number): Promise<RipeAsOverview> {
  const r = await fetchJson<{
    data?: {
      holder?: string;
      announced?: boolean;
      block?: { resource: string; desc: string; name: string };
    };
  }>("RIPEstat-AS", `${RIPE}/as-overview/data.json?resource=AS${asn}&sourceapp=netwof`, {
    cacheTtl: 86400,
    timeoutMs: 2200,
  });
  return {
    asn,
    holder: r.data?.holder ?? null,
    announced: Boolean(r.data?.announced),
    block: r.data?.block ?? null,
  };
}

export interface RipeAnnouncedPrefixes {
  v4Count: number;
  v6Count: number;
  prefixes: string[];
}

export async function ripeAnnouncedPrefixes(asn: number): Promise<RipeAnnouncedPrefixes> {
  const r = await fetchJson<{
    data?: { prefixes?: { prefix: string }[] };
  }>("RIPEstat-Prefixes", `${RIPE}/announced-prefixes/data.json?resource=AS${asn}&sourceapp=netwof`, {
    cacheTtl: 3600,
    timeoutMs: 3500,
  });
  const all = (r.data?.prefixes ?? []).map((p) => p.prefix);
  const v6 = all.filter((p) => p.includes(":"));
  const v4 = all.filter((p) => !p.includes(":"));
  return {
    v4Count: v4.length,
    v6Count: v6.length,
    prefixes: all.slice(0, 120),
  };
}

export interface RipeAsnNeighbours {
  leftCount: number;
  rightCount: number;
  uncertainCount: number;
  neighbours: { asn: number; type: "left" | "right" | "uncertain"; power: number }[];
}

export async function ripeAsnNeighbours(asn: number): Promise<RipeAsnNeighbours> {
  const r = await fetchJson<{
    data?: {
      neighbour_counts?: { left: number; right: number; uncertain: number };
      neighbours?: { asn: number; type: "left" | "right" | "uncertain"; power: number }[];
    };
  }>("RIPEstat-Neighbours", `${RIPE}/asn-neighbours/data.json?resource=AS${asn}&sourceapp=netwof`, {
    cacheTtl: 3600,
    timeoutMs: 3500,
  });
  const list = (r.data?.neighbours ?? [])
    .slice()
    .sort((a, b) => (b.power ?? 0) - (a.power ?? 0))
    .slice(0, 60);
  return {
    leftCount: r.data?.neighbour_counts?.left ?? 0,
    rightCount: r.data?.neighbour_counts?.right ?? 0,
    uncertainCount: r.data?.neighbour_counts?.uncertain ?? 0,
    neighbours: list,
  };
}

export interface RipeRoutingHistoryPoint {
  origin: number;
  prefix: string;
  firstSeen: string;
  lastSeen: string;
}

export async function ripeRoutingHistory(resource: string): Promise<RipeRoutingHistoryPoint[]> {
  const r = await fetchJson<{
    data?: {
      by_origin?: {
        origin: string;
        prefixes: { prefix: string; timelines: { starttime: string; endtime: string }[] }[];
      }[];
    };
  }>(
    "RIPEstat-History",
    `${RIPE}/routing-history/data.json?resource=${encodeURIComponent(resource)}&max_samples=50&sourceapp=netwof`,
    { cacheTtl: 3600, timeoutMs: 3500 },
  );
  const out: RipeRoutingHistoryPoint[] = [];
  for (const o of r.data?.by_origin ?? []) {
    for (const p of o.prefixes ?? []) {
      const tls = p.timelines ?? [];
      if (!tls.length) continue;
      out.push({
        origin: Number(o.origin),
        prefix: p.prefix,
        firstSeen: tls[0].starttime,
        lastSeen: tls[tls.length - 1].endtime,
      });
    }
  }
  return out.slice(0, 40);
}

export interface RipeWhoisRecord {
  key: string;
  value: string;
}

export async function ripeWhois(resource: string): Promise<{ records: RipeWhoisRecord[]; authorities: string[] }> {
  const r = await fetchJson<{
    data?: {
      records?: RipeWhoisRecord[][];
      authorities?: string[];
    };
  }>("RIPEstat-Whois", `${RIPE}/whois/data.json?resource=${encodeURIComponent(resource)}&sourceapp=netwof`, {
    cacheTtl: 3600,
    timeoutMs: 3500,
  });
  const flat: RipeWhoisRecord[] = [];
  const keep = new Set([
    "NetRange", "CIDR", "NetName", "Organization", "OrgName", "Country", "RegDate", "Updated",
    "inetnum", "inet6num", "netname", "descr", "country", "admin-c", "org", "aut-num", "as-name", "created", "last-modified",
  ]);
  for (const grp of r.data?.records ?? []) {
    for (const item of grp) {
      if (keep.has(item.key)) flat.push({ key: item.key, value: item.value });
    }
  }
  return { records: flat.slice(0, 40), authorities: r.data?.authorities ?? [] };
}

/* ---------------- PeeringDB ---------------- */

export interface PeeringDbNet {
  name: string;
  aka: string;
  website: string;
  info_type: string;
  info_scope: string;
  info_traffic: string;
  info_ratio: string;
  irr_as_set: string;
  ix_count: number;
  fac_count: number;
  info_ipv6: boolean;
}

export async function peeringDbNet(asn: number): Promise<PeeringDbNet | null> {
  const r = await fetchJson<{ data?: PeeringDbNet[] }>(
    "PeeringDB",
    `https://www.peeringdb.com/api/net?asn=${asn}`,
    { cacheTtl: 86400, timeoutMs: 2200 },
  );
  const net = r.data?.[0];
  if (!net) return null;
  return {
    name: net.name ?? "",
    aka: net.aka ?? "",
    website: net.website ?? "",
    info_type: net.info_type ?? "",
    info_scope: net.info_scope ?? "",
    info_traffic: net.info_traffic ?? "",
    info_ratio: net.info_ratio ?? "",
    irr_as_set: net.irr_as_set ?? "",
    ix_count: net.ix_count ?? 0,
    fac_count: net.fac_count ?? 0,
    info_ipv6: Boolean(net.info_ipv6),
  };
}

/* ---------------- Cloudflare DoH: PTR / A / AAAA / DNSBL ---------------- */

interface DohAnswer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}

interface DohResponse {
  Status: number;
  Answer?: DohAnswer[];
}

export async function dohQuery(name: string, type: string): Promise<DohResponse> {
  const qs = `name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  try {
    return await fetchJson<DohResponse>("Cloudflare-DoH", `https://cloudflare-dns.com/dns-query?${qs}`, {
      headers: { accept: "application/dns-json" },
      cacheTtl: 300,
      timeoutMs: 3000,
    });
  } catch {
    return fetchJson<DohResponse>("Google-DoH", `https://dns.google/resolve?${qs}`, {
      headers: { accept: "application/dns-json" },
      cacheTtl: 300,
      timeoutMs: 3500,
    });
  }
}

export async function lookupPTR(ip: string): Promise<string[]> {
  const parsed = parseIP(ip);
  if (!parsed) return [];
  const q = reverseName(parsed);
  const res = await dohQuery(q, "PTR");
  if (res.Status !== 0 || !res.Answer) return [];
  return res.Answer.filter((a) => a.type === 12).map((a) => a.data.replace(/\.$/, ""));
}

export async function resolveHost(host: string): Promise<{ ipv4: string[]; ipv6: string[] }> {
  const [a, aaaa] = await Promise.allSettled([dohQuery(host, "A"), dohQuery(host, "AAAA")]);
  const ipv4 =
    a.status === "fulfilled" && a.value.Answer
      ? a.value.Answer.filter((x) => x.type === 1).map((x) => x.data)
      : [];
  const ipv6 =
    aaaa.status === "fulfilled" && aaaa.value.Answer
      ? aaaa.value.Answer.filter((x) => x.type === 28).map((x) => x.data)
      : [];
  return { ipv4, ipv6 };
}

export interface DnsblHit {
  list: string;
  zone: string;
  listed: boolean;
  code: string | null;
}

const DNSBL_ZONES: { list: string; zone: string }[] = [
  { list: "Spamhaus ZEN", zone: "zen.spamhaus.org" },
  { list: "SpamCop", zone: "bl.spamcop.net" },
  { list: "SORBS", zone: "dnsbl.sorbs.net" },
  { list: "Barracuda", zone: "b.barracudacentral.org" },
  { list: "UCEPROTECT L1", zone: "dnsbl-1.uceprotect.net" },
  { list: "DroneBL", zone: "dnsbl.dronebl.org" },
];

async function dohFast(name: string, type: string, timeoutMs = 1300): Promise<DohResponse> {
  const qs = `name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  return fetchJson<DohResponse>("Cloudflare-DoH", `https://cloudflare-dns.com/dns-query?${qs}`, {
    headers: { accept: "application/dns-json" },
    cacheTtl: 300,
    timeoutMs,
  });
}

export async function checkDnsbl(ip: string): Promise<DnsblHit[]> {
  const parsed = parseIP(ip);
  const label = parsed ? dnsblLabel(parsed) : null;
  if (!label) return [];
  const checks = await Promise.all(
    DNSBL_ZONES.map(async ({ list, zone }): Promise<DnsblHit> => {
      try {
        const res = await dohFast(`${label}.${zone}`, "A", 1300);
        const ans = res.Status === 0 ? res.Answer?.find((a) => a.type === 1)?.data ?? null : null;
        // Spamhaus 返回 127.255.255.25x 表示公共解析器被限流，不是命中黑名单
        const isQueryError = ans?.startsWith("127.255.255.") ?? false;
        const listed = Boolean(ans && ans.startsWith("127.") && !isQueryError);
        return { list, zone, listed, code: listed ? ans : null };
      } catch {
        return { list, zone, listed: false, code: null };
      }
    }),
  );
  return checks;
}

/* ---------------- Tor 出口节点列表（只读参考表，边缘缓存 + 内存 Set 极速查表） ---------------- */

let torExitSnapshot: { expiresAt: number; set: ReadonlySet<string> } | null = null;

export async function isTorExit(ip: string): Promise<boolean> {
  const now = Date.now();
  if (torExitSnapshot && torExitSnapshot.expiresAt > now) {
    return torExitSnapshot.set.has(ip);
  }
  const txt = await fetchText("TorProject", "https://check.torproject.org/torbulkexitlist", {
    cacheTtl: 3600,
    timeoutMs: 2200,
  });
  const set = new Set(txt.split(/\r?\n/));
  torExitSnapshot = { expiresAt: now + 3600_000, set };
  return set.has(ip);
}

/* ---------------- AbuseIPDB（可选密钥） ---------------- */

export interface AbuseIpDbResult {
  abuseConfidenceScore: number;
  totalReports: number;
  numDistinctUsers: number;
  usageType: string | null;
  isp: string | null;
  domain: string | null;
  isTor: boolean;
  lastReportedAt: string | null;
}

export async function abuseIpDb(ip: string, env: AppEnv): Promise<AbuseIpDbResult | null> {
  if (!env.ABUSEIPDB_KEY) return null;
  const r = await fetchJson<{ data?: AbuseIpDbResult }>(
    "AbuseIPDB",
    `https://api.abuseipdb.com/api/v2/check?ipAddress=${encodeURIComponent(ip)}&maxAgeInDays=90`,
    {
      headers: { Key: env.ABUSEIPDB_KEY, Accept: "application/json" },
      cacheTtl: 3600,
    },
  );
  if (!r.data) throw new UpstreamError("AbuseIPDB", "响应缺少 data");
  return r.data;
}

/* ---------------- Cloudflare Radar ASN 人机流量比（可选密钥） ---------------- */

export interface RadarBotClass {
  human: number;
  bot: number;
  dateRange: string;
}

export async function radarAsnBotClass(asn: number, env: AppEnv): Promise<RadarBotClass | null> {
  if (!env.CF_API_TOKEN) return null;
  const r = await fetchJson<{
    success?: boolean;
    result?: { summary_0?: { bot?: string; human?: string }; meta?: { dateRange?: { startTime: string; endTime: string }[] } };
  }>(
    "Cloudflare-Radar",
    `https://api.cloudflare.com/client/v4/radar/http/summary/bot_class?asn=${asn}&dateRange=7d&format=json`,
    {
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` },
      cacheTtl: 21600,
      timeoutMs: 5000,
    },
  );
  const s = r.result?.summary_0;
  if (!s || (s.human === undefined && s.bot === undefined)) {
    throw new UpstreamError("Cloudflare-Radar", "该 ASN 暂无足够流量统计");
  }
  return {
    human: Number(s.human ?? 0),
    bot: Number(s.bot ?? 0),
    dateRange: "7d",
  };
}
