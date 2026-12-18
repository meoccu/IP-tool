/** 综合 IP 查询编排：多源并发拉取、地理共识、风控聚合、批量查询 */
import type { AppEnv } from "../env";
import { cached, settle, type SourceResult } from "../lib/http";
import { ipv4ToNumber, neighborNet, parseIP, specialRange, type ParsedIP } from "../lib/ip";
import {
  geoFromGeoJs,
  geoFromIpApiCom,
  geoFromIpApiIs,
  geoFromIpGuide,
  geoFromIpInfo,
  geoFromIpSb,
  geoJs,
  ipApiCom,
  ipApiComBatch,
  ipApiIs,
  ipGuide,
  ipInfo,
  ipSb,
  ripeGeo,
  type GeoView,
  type IpApiComRaw,
  type IpApiIsRaw,
  type IpInfoRaw,
} from "../sources/geo";
import {
  abuseIpDb,
  checkDnsbl,
  isTorExit,
  lookupPTR,
  peeringDbNet,
  radarAsnBotClass,
  ripeAsOverview,
  ripePrefixOverview,
  ripeRirCountry,
  type AbuseIpDbResult,
  type DnsblHit,
  type PeeringDbNet,
  type RadarBotClass,
  type RipeAsOverview,
  type RipePrefixOverview,
} from "../sources/network";
import { assessRisk, type RiskAssessment } from "./risk";

export interface GeoComparisonRow {
  source: string;
  ok: boolean;
  ms: number;
  error?: string;
  country_code?: string | null;
  country?: string | null;
  region?: string | null;
  city?: string | null;
  lat?: number | null;
  lon?: number | null;
  timezone?: string | null;
  org?: string | null;
}

export interface FullIpReport {
  ip: string;
  version: 4 | 6;
  ipNumber: string | null;
  neighborSubnet: string;
  special: string | null;
  cached: boolean;
  queriedAt: string;
  geo: GeoView;
  geoSources: GeoComparisonRow[];
  network: {
    asn: number | null;
    asName: string | null;
    org: string | null;
    isp: string | null;
    prefix: string | null;
    announced: boolean | null;
    rir: string | null;
    rirCountry: string | null;
    ptr: string[];
    peeringDb: PeeringDbNet | null;
    radarBot: RadarBotClass | null;
    radarConfigured: boolean;
  };
  risk: RiskAssessment;
  dnsbl: DnsblHit[];
  abuseIpDb: AbuseIpDbResult | null;
  sourceHealth: { source: string; ok: boolean; ms: number; error?: string; skipped?: boolean }[];
}

export function extractCfGeo(cf?: IncomingRequestCfProperties): GeoView | null {
  if (!cf || typeof cf !== "object") return null;
  const lat = cf.latitude ? Number(cf.latitude) : null;
  const lon = cf.longitude ? Number(cf.longitude) : null;
  return {
    country_code: (cf.country as string | undefined) ?? null,
    country: null,
    region: (cf.region as string | undefined) ?? null,
    city: (cf.city as string | undefined) ?? null,
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    timezone: (cf.timezone as string | undefined) ?? null,
    postal: (cf.postalCode as string | undefined) ?? null,
    asn: typeof cf.asn === "number" ? cf.asn : null,
    org: (cf.asOrganization as string | undefined) ?? null,
  };
}

function pickConsensusGeo(views: GeoView[]): GeoView {
  const first = <K extends keyof GeoView>(k: K): GeoView[K] => {
    for (const v of views) {
      if (v[k] !== null && v[k] !== undefined && v[k] !== "") return v[k];
    }
    return null as GeoView[K];
  };
  // 国家码取多数票
  const ccCounts = new Map<string, number>();
  for (const v of views) {
    if (v.country_code) ccCounts.set(v.country_code, (ccCounts.get(v.country_code) ?? 0) + 1);
  }
  let bestCc: string | null = null;
  let bestCount = 0;
  for (const [cc, n] of ccCounts) {
    if (n > bestCount) { bestCc = cc; bestCount = n; }
  }
  return {
    country_code: bestCc ?? first("country_code"),
    country: first("country"),
    region: first("region"),
    city: first("city"),
    lat: first("lat"),
    lon: first("lon"),
    timezone: first("timezone"),
    postal: first("postal"),
    asn: first("asn"),
    org: first("org"),
    isp: first("isp"),
    hostname: first("hostname"),
  };
}

async function queryObservedDevices(db: D1Database | undefined, ip: string): Promise<number> {
  if (!db) return 0;
  try {
    const minDay = Math.floor(Date.now() / 86400000) - 30;
    const row = await db
      .prepare("SELECT COUNT(DISTINCT device_hash) AS cnt FROM ip_observations WHERE ip = ? AND day >= ?")
      .bind(ip, minDay)
      .first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

export async function recordDeviceObservation(db: D1Database | undefined, ip: string, deviceHash: string): Promise<void> {
  if (!db || !deviceHash) return;
  try {
    const day = Math.floor(Date.now() / 86400000);
    await db
      .prepare("INSERT OR IGNORE INTO ip_observations (ip, device_hash, day) VALUES (?, ?, ?)")
      .bind(ip, deviceHash.slice(0, 64), day)
      .run();
  } catch {
    // 观测记录失败不影响主查询
  }
}

async function buildFullReport(
  parsed: ParsedIP,
  env: AppEnv,
  cfGeo: GeoView | null,
): Promise<Omit<FullIpReport, "cached">> {
  const ip = parsed.text;
  const spec = specialRange(parsed);
  if (spec) {
    return {
      ip,
      version: parsed.version,
      ipNumber: ipv4ToNumber(parsed),
      neighborSubnet: neighborNet(parsed),
      special: spec,
      queriedAt: new Date().toISOString(),
      geo: { country_code: null, country: spec, region: null, city: null, lat: null, lon: null, timezone: null },
      geoSources: [],
      network: {
        asn: null, asName: null, org: spec, isp: null, prefix: null, announced: false,
        rir: null, rirCountry: null, ptr: [], peeringDb: null, radarBot: null, radarConfigured: Boolean(env.CF_API_TOKEN),
      },
      risk: {
        score: 0, grade: "极度纯净", isNative: null, nativeLabel: "待确认",
        rirCountry: null, geoCountry: null, usageType: "未知", proxyType: "无代理特征",
        flags: { hosting: false, proxy: false, vpn: false, tor: false, mobile: false, satellite: false, crawler: false, abuser: false, anycast: false },
        dnsblListedCount: 0,
        sharedUsers: { observed30d: 0, label: "保留/私有地址" },
        factors: [],
        scenarios: [],
      },
      dnsbl: [],
      abuseIpDb: null,
      sourceHealth: [],
    };
  }

  // 流水线加速：任一快源拿到 ASN 后立刻启动第二波（RIPEstat-AS / PeeringDB / Radar），不再苦等最慢源结束
  type Wave2Tuple = [SourceResult<RipeAsOverview>, SourceResult<PeeringDbNet | null>, SourceResult<RadarBotClass | null>];
  let earlyAsn: number | null = cfGeo?.asn ?? null;
  const wave2: { p: Promise<Wave2Tuple> | null } = { p: null };
  const triggerWave2 = (cand: number | null | undefined) => {
    if (wave2.p || !cand || cand <= 0) return;
    earlyAsn = cand;
    wave2.p = Promise.all([
      settle("RIPEstat-AS", () => ripeAsOverview(cand)),
      settle("PeeringDB", () => peeringDbNet(cand)),
      settle("Cloudflare-Radar", () => radarAsnBotClass(cand, env)),
    ]);
  };
  if (earlyAsn) triggerWave2(earlyAsn);

  const pIpApiCom = settle("ip-api.com", () => ipApiCom(ip)).then((r) => {
    if (r.ok) {
      const m = r.data.as ? Number(/^AS(\d+)/.exec(r.data.as)?.[1]) || null : null;
      triggerWave2(m);
    }
    return r;
  });
  const pIpInfo = settle("ipinfo.io", () => ipInfo(ip, env)).then((r) => {
    if (r.ok) {
      const m = r.data.org ? Number(/^AS(\d+)/.exec(r.data.org)?.[1]) || null : null;
      triggerWave2(m);
    }
    return r;
  });
  const pIpSb = settle("ip.sb", () => ipSb(ip)).then((r) => {
    if (r.ok) triggerWave2(r.data.asn);
    return r;
  });
  const pGeoJs = settle("geojs.io", () => geoJs(ip)).then((r) => {
    if (r.ok) triggerWave2(r.data.asn);
    return r;
  });
  const pIpGuide = settle("ip.guide", () => ipGuide(ip)).then((r) => {
    if (r.ok) triggerWave2(r.data.network?.autonomous_system?.asn);
    return r;
  });
  const pIpApiIs = settle("ipapi.is", () => ipApiIs(ip, env)).then((r) => {
    if (r.ok) triggerWave2(r.data.asn?.asn);
    return r;
  });

  // 第一波并行：所有 IP 级公开数据源（同时已自动流水线触发第二波 ASN 级查询）
  const [
    rIpApiCom,
    rIpInfo,
    rIpSb,
    rGeoJs,
    rIpGuide,
    rIpApiIs,
    rRipeGeo,
    rRipeRir,
    rRipePrefix,
    rPtr,
    rDnsbl,
    rTor,
    rAbuse,
    observed30d,
  ] = await Promise.all([
    pIpApiCom,
    pIpInfo,
    pIpSb,
    pGeoJs,
    pIpGuide,
    pIpApiIs,
    settle("RIPEstat-Geo", () => ripeGeo(ip)),
    settle("RIPEstat-RIR", () => ripeRirCountry(ip)),
    settle("RIPEstat-Prefix", () => ripePrefixOverview(ip)),
    settle("PTR", () => lookupPTR(ip)),
    settle("DNSBL", () => checkDnsbl(ip)),
    settle("TorProject", () => isTorExit(ip)),
    settle("AbuseIPDB", () => abuseIpDb(ip, env)),
    queryObservedDevices(env.DB, ip),
  ]);

  const dIpApiCom: IpApiComRaw | null = rIpApiCom.ok ? rIpApiCom.data : null;
  const dIpInfo: IpInfoRaw | null = rIpInfo.ok ? rIpInfo.data : null;
  const dIpSb = rIpSb.ok ? rIpSb.data : null;
  const dGeoJs = rGeoJs.ok ? rGeoJs.data : null;
  const dIpGuide = rIpGuide.ok ? rIpGuide.data : null;
  const dIpApiIs: IpApiIsRaw | null = rIpApiIs.ok ? rIpApiIs.data : null;
  const dRipePrefix: RipePrefixOverview | null = rRipePrefix.ok ? rRipePrefix.data : null;
  const dRipeRir = rRipeRir.ok ? rRipeRir.data : null;
  const dDnsbl: DnsblHit[] = rDnsbl.ok ? rDnsbl.data : [];
  const dAbuse: AbuseIpDbResult | null = rAbuse.ok ? rAbuse.data : null;
  const dPtr: string[] = rPtr.ok ? rPtr.data : [];

  // 组装多源地理对比
  const geoSources: GeoComparisonRow[] = [];
  const geoViews: GeoView[] = [];
  if (cfGeo) {
    geoViews.push(cfGeo);
    geoSources.push({
      source: "Cloudflare 边缘",
      ok: true,
      ms: 0,
      country_code: cfGeo.country_code,
      region: cfGeo.region,
      city: cfGeo.city,
      lat: cfGeo.lat,
      lon: cfGeo.lon,
      timezone: cfGeo.timezone,
      org: cfGeo.org,
    });
  }
  const addGeoRow = (res: SourceResult<unknown>, view: GeoView | null) => {
    if (res.ok && view) {
      // 若返回空地理记录（如 ipapi.is 对部分 Anycast 返回空 location），不计入空行
      if (!view.country_code && !view.country && !view.city && view.lat === null) return;
      geoViews.push(view);
      geoSources.push({
        source: res.source,
        ok: true,
        ms: res.ms,
        country_code: view.country_code,
        country: view.country,
        region: view.region,
        city: view.city,
        lat: view.lat,
        lon: view.lon,
        timezone: view.timezone,
        org: view.org ?? view.isp,
      });
    } else if (!res.ok) {
      geoSources.push({ source: res.source, ok: false, ms: res.ms, error: res.error });
    }
  };
  addGeoRow(rIpApiCom, dIpApiCom ? geoFromIpApiCom(dIpApiCom) : null);
  addGeoRow(rIpSb, dIpSb ? geoFromIpSb(dIpSb) : null);
  addGeoRow(rGeoJs, dGeoJs ? geoFromGeoJs(dGeoJs) : null);
  addGeoRow(rIpInfo, dIpInfo ? geoFromIpInfo(dIpInfo) : null);
  addGeoRow(rIpGuide, dIpGuide ? geoFromIpGuide(dIpGuide) : null);
  addGeoRow(rIpApiIs, dIpApiIs ? geoFromIpApiIs(dIpApiIs) : null);
  addGeoRow(rRipeGeo, rRipeGeo.ok ? rRipeGeo.data : null);

  const consensusGeo = pickConsensusGeo(geoViews);

  // 确定最终 ASN，等待早已并行发出的第二波结果
  const asn =
    dRipePrefix?.asns?.[0]?.asn ??
    dIpGuide?.network?.autonomous_system?.asn ??
    earlyAsn ??
    consensusGeo.asn ??
    dIpApiIs?.asn?.asn ??
    null;

  if (!wave2.p && asn) triggerWave2(asn);

  let rAsOv: SourceResult<RipeAsOverview> | null = null;
  let rPdb: SourceResult<PeeringDbNet | null> | null = null;
  let rRadar: SourceResult<RadarBotClass | null> | null = null;

  if (wave2.p) {
    [rAsOv, rPdb, rRadar] = await wave2.p;
  }

  const dPdb = rPdb && rPdb.ok ? rPdb.data : null;
  const dRadar = rRadar && rRadar.ok ? rRadar.data : null;
  const dAsOv = rAsOv && rAsOv.ok ? rAsOv.data : null;

  const org =
    dIpApiCom?.org ||
    dIpApiIs?.asn?.org ||
    dIpApiIs?.company?.name ||
    dRipePrefix?.asns?.[0]?.holder ||
    dAsOv?.holder ||
    consensusGeo.org ||
    null;

  const isp = dIpApiCom?.isp || dIpSb?.isp || dIpApiIs?.company?.name || org;
  const ptrList = dPtr.length
    ? [...new Set(dPtr)]
    : [...new Set([dIpApiCom?.reverse, dIpInfo?.hostname].filter((x): x is string => Boolean(x)))];

  const rirCountry =
    dRipeRir?.country ??
    dIpGuide?.network?.autonomous_system?.country ??
    dIpApiIs?.asn?.country ??
    null;

  const risk = assessRisk({
    ipApiCom: dIpApiCom,
    ipInfo: dIpInfo,
    ipApiIs: dIpApiIs,
    abuseIpDb: dAbuse,
    peeringDb: dPdb,
    radarBot: dRadar,
    dnsbl: dDnsbl,
    isTorList: rTor.ok ? rTor.data : false,
    rirCountry,
    geoCountry: consensusGeo.country_code,
    observedDevices30d: observed30d,
    orgText: org,
  });

  const allRes: SourceResult<unknown>[] = [
    rIpApiCom, rIpInfo, rIpSb, rGeoJs, rIpGuide, rIpApiIs, rRipeGeo, rRipeRir, rRipePrefix, rPtr, rDnsbl, rTor, rAbuse,
    ...(rAsOv ? [rAsOv] : []),
    ...(rPdb ? [rPdb] : []),
    ...(rRadar ? [rRadar] : []),
  ];

  return {
    ip,
    version: parsed.version,
    ipNumber: ipv4ToNumber(parsed),
    neighborSubnet: neighborNet(parsed),
    special: null,
    queriedAt: new Date().toISOString(),
    geo: { ...consensusGeo, asn, org, isp, hostname: ptrList[0] ?? null },
    geoSources,
    network: {
      asn,
      asName: dIpApiCom?.asname ?? dAsOv?.holder ?? dRipePrefix?.asns?.[0]?.holder ?? dIpGuide?.network?.autonomous_system?.name ?? null,
      org,
      isp,
      prefix: dRipePrefix?.prefix ?? dIpGuide?.network?.cidr ?? dIpApiIs?.asn?.route ?? dRipeRir?.resource ?? null,
      announced: dRipePrefix?.announced ?? dAsOv?.announced ?? null,
      rir: dIpApiIs?.rir ?? dIpGuide?.network?.autonomous_system?.rir ?? dRipePrefix?.block?.desc ?? dAsOv?.block?.desc ?? null,
      rirCountry,
      ptr: ptrList,
      peeringDb: dPdb,
      radarBot: dRadar,
      radarConfigured: Boolean(env.CF_API_TOKEN),
    },
    risk,
    dnsbl: dDnsbl,
    abuseIpDb: dAbuse,
    sourceHealth: allRes.map((r) => ({
      source: r.source,
      ok: r.ok,
      ms: r.ms,
      ...(r.ok ? {} : { error: r.error, skipped: r.skipped }),
    })),
  };
}

export async function lookupFullIp(
  ipStr: string,
  env: AppEnv,
  ctx: Pick<ExecutionContext, "waitUntil">,
  opts?: { cfGeo?: GeoView | null; bypassCache?: boolean },
): Promise<FullIpReport> {
  const parsed = parseIP(ipStr);
  if (!parsed) throw new Error("无效的 IP 地址");
  if (opts?.cfGeo) {
    const data = await buildFullReport(parsed, env, opts.cfGeo);
    return { ...data, cached: false };
  }
  const { value, hit } = await cached(
    ctx,
    `ip-v1:${parsed.text}`,
    600,
    () => buildFullReport(parsed, env, null),
    Boolean(opts?.bypassCache),
  );
  return { ...value, cached: hit };
}

/* ---------------- 批量摘要查询（出口检测 / 批量工具共用） ---------------- */

export interface IpAbstract {
  ip: string;
  ok: boolean;
  country_code: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  asn: number | null;
  org: string | null;
  isp: string | null;
  reverse: string | null;
  hosting: boolean;
  proxy: boolean;
  mobile: boolean;
  usageType: string;
  error?: string;
}

export async function lookupBatchAbstract(rawIps: string[]): Promise<IpAbstract[]> {
  const unique: string[] = [];
  const seen = new Set<string>();
  const invalid: IpAbstract[] = [];

  for (const s of rawIps.slice(0, 50)) {
    const p = parseIP(s);
    if (!p) {
      invalid.push({
        ip: s, ok: false, country_code: null, country: null, region: null, city: null,
        lat: null, lon: null, asn: null, org: null, isp: null, reverse: null,
        hosting: false, proxy: false, mobile: false, usageType: "无效", error: "IP 格式无效",
      });
      continue;
    }
    const spec = specialRange(p);
    if (spec) {
      invalid.push({
        ip: p.text, ok: true, country_code: null, country: spec, region: null, city: null,
        lat: null, lon: null, asn: null, org: spec, isp: null, reverse: null,
        hosting: false, proxy: false, mobile: false, usageType: spec,
      });
      continue;
    }
    if (!seen.has(p.text)) {
      seen.add(p.text);
      unique.push(p.text);
    }
  }

  if (!unique.length) return invalid;

  try {
    const rows = await ipApiComBatch(unique);
    const mapped: IpAbstract[] = rows.map((r) => {
      if (r.status !== "success") {
        return {
          ip: r.query, ok: false, country_code: null, country: null, region: null, city: null,
          lat: null, lon: null, asn: null, org: null, isp: null, reverse: null,
          hosting: false, proxy: false, mobile: false, usageType: "未知", error: r.message ?? "查询失败",
        };
      }
      const asn = r.as ? Number(/^AS(\d+)/.exec(r.as)?.[1]) || null : null;
      const usageType = r.mobile ? "移动网络" : r.hosting ? "机房 IP" : r.proxy ? "代理节点" : "住宅/商业宽带";
      return {
        ip: r.query,
        ok: true,
        country_code: r.countryCode ?? null,
        country: r.country ?? null,
        region: r.regionName || null,
        city: r.city || null,
        lat: r.lat ?? null,
        lon: r.lon ?? null,
        asn,
        org: r.org || r.asname || null,
        isp: r.isp || null,
        reverse: r.reverse || null,
        hosting: Boolean(r.hosting),
        proxy: Boolean(r.proxy),
        mobile: Boolean(r.mobile),
        usageType,
      };
    });
    return [...mapped, ...invalid];
  } catch {
    // 降级逐条用 api.ip.sb
    const fallback = await Promise.all(
      unique.map(async (ip): Promise<IpAbstract> => {
        try {
          const w = await ipSb(ip);
          return {
            ip, ok: true, country_code: w.country_code ?? null, country: w.country ?? null,
            region: w.region ?? null, city: w.city ?? null, lat: w.latitude ?? null, lon: w.longitude ?? null,
            asn: w.asn ?? null, org: w.asn_organization ?? w.organization ?? null, isp: w.isp ?? null,
            reverse: null, hosting: false, proxy: false, mobile: false, usageType: "未知",
          };
        } catch (e) {
          return {
            ip, ok: false, country_code: null, country: null, region: null, city: null,
            lat: null, lon: null, asn: null, org: null, isp: null, reverse: null,
            hosting: false, proxy: false, mobile: false, usageType: "未知",
            error: e instanceof Error ? e.message : "查询失败",
          };
        }
      }),
    );
    return [...fallback, ...invalid];
  }
}
