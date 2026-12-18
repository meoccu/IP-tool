/** 地理与基础归属数据源。每个函数返回归一化 GeoView 或抛错；未配置返回 null。 */
import type { AppEnv } from "../env";
import { fetchJson, UpstreamError } from "../lib/http";

export interface GeoView {
  country_code: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  timezone: string | null;
  postal?: string | null;
  asn?: number | null;
  org?: string | null;
  isp?: string | null;
  hostname?: string | null;
}

/* ---------------- ip-api.com（免费、HTTP、每分钟 45 次） ---------------- */

export interface IpApiComRaw {
  status: string; message?: string; query: string;
  continent?: string; continentCode?: string; country?: string; countryCode?: string;
  regionName?: string; city?: string; district?: string; zip?: string;
  lat?: number; lon?: number; timezone?: string; offset?: number; currency?: string;
  isp?: string; org?: string; as?: string; asname?: string; reverse?: string;
  mobile?: boolean; proxy?: boolean; hosting?: boolean;
}

const IPAPI_FIELDS = "66846719"; // 全部字段

export async function ipApiCom(ip: string): Promise<IpApiComRaw> {
  const r = await fetchJson<IpApiComRaw>("ip-api.com", `http://ip-api.com/json/${ip}?fields=${IPAPI_FIELDS}&lang=zh-CN`, {
    cacheTtl: 3600,
    timeoutMs: 2200,
  });
  if (r.status !== "success") throw new UpstreamError("ip-api.com", r.message ?? "查询失败");
  return r;
}

export async function ipApiComBatch(ips: string[]): Promise<IpApiComRaw[]> {
  return fetchJson<IpApiComRaw[]>("ip-api.com", `http://ip-api.com/batch?fields=${IPAPI_FIELDS}&lang=zh-CN`, {
    method: "POST",
    body: JSON.stringify(ips.map((query) => ({ query }))),
    headers: { "content-type": "application/json" },
    timeoutMs: 8000,
  });
}

export function geoFromIpApiCom(r: IpApiComRaw): GeoView {
  const asn = r.as ? Number(/^AS(\d+)/.exec(r.as)?.[1]) || null : null;
  return {
    country_code: r.countryCode ?? null, country: r.country ?? null, region: r.regionName || null,
    city: r.city || null, lat: r.lat ?? null, lon: r.lon ?? null, timezone: r.timezone ?? null,
    postal: r.zip || null, asn, org: r.org || r.asname || null, isp: r.isp ?? null, hostname: r.reverse || null,
  };
}

/* ---------------- ipinfo.io（无 token 每月 5 万次，有 token 更多字段） ---------------- */

export interface IpInfoRaw {
  ip: string; hostname?: string; city?: string; region?: string; country?: string; loc?: string;
  org?: string; postal?: string; timezone?: string; bogon?: boolean; anycast?: boolean;
  asn?: { asn: string; name: string; domain: string; route: string; type: string };
  company?: { name: string; domain: string; type: string };
  privacy?: { vpn: boolean; proxy: boolean; tor: boolean; relay: boolean; hosting: boolean; service: string };
}

export async function ipInfo(ip: string, env: AppEnv): Promise<IpInfoRaw> {
  const q = env.IPINFO_TOKEN ? `?token=${env.IPINFO_TOKEN}` : "";
  return fetchJson<IpInfoRaw>("ipinfo.io", `https://ipinfo.io/${ip}/json${q}`, { cacheTtl: 3600, timeoutMs: 2200 });
}

export function geoFromIpInfo(r: IpInfoRaw): GeoView {
  const [lat, lon] = (r.loc ?? "").split(",").map(Number);
  const asn = r.org ? Number(/^AS(\d+)/.exec(r.org)?.[1]) || null : null;
  return {
    country_code: r.country ?? null, country: null, region: r.region ?? null, city: r.city ?? null,
    lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null,
    timezone: r.timezone ?? null, postal: r.postal ?? null, asn,
    org: r.org ? r.org.replace(/^AS\d+\s*/, "") : null, hostname: r.hostname ?? null,
  };
}

/* ---------------- api.ip.sb（免费、无密钥、限流宽松） ---------------- */

export interface IpSbRaw {
  ip: string;
  country?: string;
  country_code?: string;
  region?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  timezone?: string;
  postal_code?: string;
  asn?: number;
  asn_organization?: string;
  organization?: string;
  isp?: string;
}

export async function ipSb(ip: string): Promise<IpSbRaw> {
  return fetchJson<IpSbRaw>("ip.sb", `https://api.ip.sb/geoip/${ip}`, { cacheTtl: 3600, timeoutMs: 2200 });
}

export function geoFromIpSb(r: IpSbRaw): GeoView {
  return {
    country_code: r.country_code ?? null,
    country: r.country ?? null,
    region: r.region ?? null,
    city: r.city ?? null,
    lat: typeof r.latitude === "number" ? r.latitude : null,
    lon: typeof r.longitude === "number" ? r.longitude : null,
    timezone: r.timezone ?? null,
    postal: r.postal_code ?? null,
    asn: typeof r.asn === "number" ? r.asn : null,
    org: r.asn_organization ?? r.organization ?? null,
    isp: r.isp ?? r.organization ?? null,
  };
}

/* ---------------- get.geojs.io（免费、无密钥、无配额限制） ---------------- */

export interface GeoJsRaw {
  ip: string;
  country?: string;
  country_code?: string;
  region?: string;
  city?: string;
  latitude?: string | number;
  longitude?: string | number;
  timezone?: string;
  asn?: number;
  organization_name?: string;
  organization?: string;
}

export async function geoJs(ip: string): Promise<GeoJsRaw> {
  return fetchJson<GeoJsRaw>("geojs.io", `https://get.geojs.io/v1/ip/geo/${ip}.json`, {
    cacheTtl: 3600,
    timeoutMs: 2200,
  });
}

export function geoFromGeoJs(r: GeoJsRaw): GeoView {
  const lat = Number(r.latitude);
  const lon = Number(r.longitude);
  return {
    country_code: r.country_code && r.country_code !== "nil" ? r.country_code : null,
    country: r.country && r.country !== "nil" ? r.country : null,
    region: r.region && r.region !== "nil" ? r.region : null,
    city: r.city && r.city !== "nil" ? r.city : null,
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    timezone: r.timezone && r.timezone !== "nil" ? r.timezone : null,
    asn: typeof r.asn === "number" && r.asn > 0 ? r.asn : null,
    org: r.organization_name ?? r.organization ?? null,
  };
}

/* ---------------- ip.guide（免费、含 BGP 前缀与 RIR 信息） ---------------- */

export interface IpGuideRaw {
  ip: string;
  network?: {
    cidr?: string;
    autonomous_system?: {
      asn?: number;
      name?: string;
      organization?: string;
      country?: string;
      rir?: string;
    };
  };
  location?: {
    city?: string;
    country?: string;
    timezone?: string;
    latitude?: number;
    longitude?: number;
  };
}

export async function ipGuide(ip: string): Promise<IpGuideRaw> {
  return fetchJson<IpGuideRaw>("ip.guide", `https://ip.guide/${ip}`, { cacheTtl: 3600, timeoutMs: 2200 });
}

export function geoFromIpGuide(r: IpGuideRaw): GeoView {
  const l = r.location ?? {};
  const as = r.network?.autonomous_system;
  return {
    country_code: null,
    country: l.country ?? null,
    region: null,
    city: l.city ?? null,
    lat: typeof l.latitude === "number" ? l.latitude : null,
    lon: typeof l.longitude === "number" ? l.longitude : null,
    timezone: l.timezone ?? null,
    asn: typeof as?.asn === "number" ? as.asn : null,
    org: as?.organization ?? as?.name ?? null,
  };
}

/* ---------------- ipapi.is（免费每日 1000 次，含代理/VPN/机房/滥用判定） ---------------- */

export interface IpApiIsRaw {
  ip: string; rir?: string;
  is_bogon?: boolean; is_mobile?: boolean; is_satellite?: boolean; is_crawler?: boolean | string;
  is_datacenter?: boolean; is_tor?: boolean; is_proxy?: boolean; is_vpn?: boolean; is_abuser?: boolean;
  company?: { name?: string; abuser_score?: string; domain?: string; type?: string; network?: string };
  datacenter?: { datacenter?: string; network?: string };
  vpn?: { service?: string; url?: string; type?: string };
  asn?: { asn?: number; abuser_score?: string; route?: string; descr?: string; country?: string; org?: string; domain?: string; type?: string; rir?: string; created?: string };
  location?: { country?: string; country_code?: string; state?: string; city?: string; latitude?: number; longitude?: number; zip?: string; timezone?: string };
  error?: string;
}

export async function ipApiIs(ip: string, env: AppEnv): Promise<IpApiIsRaw> {
  const key = env.IPAPIIS_KEY ? `&key=${env.IPAPIIS_KEY}` : "";
  const r = await fetchJson<IpApiIsRaw>("ipapi.is", `https://api.ipapi.is/?q=${ip}${key}`, {
    cacheTtl: 3600,
    timeoutMs: 2000,
  });
  if (r.error) throw new UpstreamError("ipapi.is", r.error);
  return r;
}

export function geoFromIpApiIs(r: IpApiIsRaw): GeoView {
  const l = r.location ?? {};
  return {
    country_code: l.country_code ?? null, country: l.country ?? null, region: l.state ?? null,
    city: l.city ?? null, lat: l.latitude ?? null, lon: l.longitude ?? null, timezone: l.timezone ?? null,
    postal: l.zip ?? null, asn: r.asn?.asn ?? null, org: r.asn?.org ?? r.company?.name ?? null,
    isp: r.company?.name ?? null,
  };
}

/** "0.0039 (Low)" → 0.0039 */
export function parseAbuserScore(s?: string): number | null {
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/* ---------------- RIPEstat maxmind-geo-lite ---------------- */

interface RipeGeoRaw {
  data: { located_resources: { locations: { country: string; city: string; latitude: number; longitude: number; covered_percentage: number }[] }[] };
}

export async function ripeGeo(ip: string): Promise<GeoView> {
  const r = await fetchJson<RipeGeoRaw>("RIPEstat", `https://stat.ripe.net/data/maxmind-geo-lite/data.json?resource=${ip}&sourceapp=netwof`, {
    cacheTtl: 86400,
    timeoutMs: 1800,
  });
  const loc = r.data?.located_resources?.[0]?.locations?.[0];
  if (!loc || !loc.country || loc.country === "?") throw new UpstreamError("RIPEstat", "无地理数据");
  const isZero = loc.latitude === 0 && loc.longitude === 0;
  return {
    country_code: loc.country,
    country: null,
    region: null,
    city: loc.city || null,
    lat: !isZero && typeof loc.latitude === "number" ? loc.latitude : null,
    lon: !isZero && typeof loc.longitude === "number" ? loc.longitude : null,
    timezone: null,
  };
}
