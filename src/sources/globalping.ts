/** Globalping API：多地 Ping / Traceroute / MTR / DNS / HTTP 探测 */
import type { AppEnv } from "../env";
import { fetchJson, UpstreamError } from "../lib/http";

const BASE = "https://api.globalping.io/v1";

export type ProbeType = "ping" | "traceroute" | "mtr" | "dns" | "http";

export interface ProbeLocation {
  magic?: string;
  country?: string;
  continent?: string;
  city?: string;
  limit?: number;
}

export interface CreateProbeInput {
  type: ProbeType;
  target: string;
  locations?: ProbeLocation[];
  limit?: number;
  measurementOptions?: Record<string, unknown>;
}

export const DEFAULT_PROBE_LOCATIONS: ProbeLocation[] = [
  { country: "HK", limit: 1 },
  { country: "JP", limit: 1 },
  { country: "SG", limit: 1 },
  { country: "TW", limit: 1 },
  { country: "US", limit: 2 },
  { country: "DE", limit: 1 },
  { country: "GB", limit: 1 },
];

export const REGION_PRESETS: Record<string, { label: string; locations: ProbeLocation[] }> = {
  global: {
    label: "全球均衡",
    locations: DEFAULT_PROBE_LOCATIONS,
  },
  asia: {
    label: "亚太优先",
    locations: [
      { country: "HK", limit: 2 },
      { country: "TW", limit: 1 },
      { country: "JP", limit: 2 },
      { country: "SG", limit: 2 },
      { country: "KR", limit: 1 },
    ],
  },
  cn_nearby: {
    label: "中国及周边",
    locations: [
      { country: "CN", limit: 2 },
      { country: "HK", limit: 2 },
      { country: "TW", limit: 1 },
      { country: "JP", limit: 2 },
      { country: "SG", limit: 1 },
    ],
  },
  us_eu: {
    label: "欧美骨干",
    locations: [
      { country: "US", limit: 3 },
      { country: "CA", limit: 1 },
      { country: "GB", limit: 1 },
      { country: "DE", limit: 2 },
      { country: "NL", limit: 1 },
    ],
  },
};

function authHeaders(env: AppEnv): Record<string, string> {
  const h: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
  };
  if (env.GLOBALPING_TOKEN) h.authorization = `Bearer ${env.GLOBALPING_TOKEN}`;
  return h;
}

export async function createMeasurement(
  input: CreateProbeInput,
  env: AppEnv,
): Promise<{ id: string; probesCount: number }> {
  const body = {
    type: input.type,
    target: input.target,
    locations: input.locations?.length ? input.locations : DEFAULT_PROBE_LOCATIONS,
    inProgressUpdates: true,
    ...(input.measurementOptions ? { measurementOptions: input.measurementOptions } : {}),
  };
  const res = await fetchJson<{ id?: string; probesCount?: number; error?: { message?: string } }>(
    "Globalping",
    `${BASE}/measurements`,
    {
      method: "POST",
      headers: authHeaders(env),
      body: JSON.stringify(body),
      timeoutMs: 8000,
    },
  );
  if (!res.id) throw new UpstreamError("Globalping", res.error?.message ?? "创建探测失败");
  return { id: res.id, probesCount: res.probesCount ?? 0 };
}

export interface GlobalpingResult {
  id: string;
  type: ProbeType;
  status: "in-progress" | "finished";
  target: string;
  createdAt: string;
  results: {
    probe: {
      continent: string;
      region: string;
      country: string;
      state: string | null;
      city: string;
      asn: number;
      network: string;
      tags?: string[];
    };
    result: {
      status: string;
      rawOutput?: string;
      resolvedAddress?: string;
      resolvedHostname?: string;
      stats?: { min?: number; max?: number; avg?: number; loss?: number; total?: number; rcv?: number };
      timings?: { ttl?: number; rtt?: number }[];
      hops?: {
        resolvedAddress?: string;
        resolvedHostname?: string;
        timings?: { rtt?: number }[];
        stats?: { min?: number; max?: number; avg?: number; loss?: number };
        asn?: number[];
      }[];
      answers?: { name: string; type: string; ttl: number; value: string }[];
      statusCode?: number;
      statusCodeName?: string;
    };
  }[];
}

export async function getMeasurement(id: string, env: AppEnv): Promise<GlobalpingResult> {
  return fetchJson<GlobalpingResult>("Globalping", `${BASE}/measurements/${encodeURIComponent(id)}`, {
    headers: authHeaders(env),
    timeoutMs: 6000,
  });
}
