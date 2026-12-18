/** 出站请求与缓存工具 */

export const UA = "Mozilla/5.0 (compatible; IPv6DogBot/0.1; +https://www.ipv6.dog)";

export class UpstreamError extends Error {
  constructor(public source: string, message: string, public status?: number) {
    super(`${source}: ${message}`);
  }
}

export interface FetchOpts {
  timeoutMs?: number;
  headers?: Record<string, string>;
  method?: string;
  body?: BodyInit;
  /** 边缘缓存秒数（使用 fetch 的 cf.cacheTtl，仅对 GET 生效） */
  cacheTtl?: number;
}

export async function fetchJson<T = unknown>(source: string, url: string, opts: FetchOpts = {}): Promise<T> {
  const res = await fetchRaw(source, url, opts);
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new UpstreamError(source, `非 JSON 响应: ${text.slice(0, 120)}`, res.status);
  }
}

export async function fetchText(source: string, url: string, opts: FetchOpts = {}): Promise<string> {
  const res = await fetchRaw(source, url, opts);
  return res.text();
}

export async function fetchRaw(source: string, url: string, opts: FetchOpts = {}): Promise<Response> {
  const init: RequestInit<RequestInitCfProperties> = {
    method: opts.method ?? "GET",
    headers: { "user-agent": UA, accept: "application/json, text/plain, */*", ...(opts.headers ?? {}) },
    body: opts.body,
    signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
  };
  if (opts.cacheTtl && (opts.method ?? "GET") === "GET") {
    init.cf = { cacheTtl: opts.cacheTtl, cacheEverything: true };
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" ? "超时" : e.message) : String(e);
    throw new UpstreamError(source, msg);
  }
  if (!res.ok) {
    if (res.status === 429) throw new UpstreamError(source, "上游限流（429）", 429);
    if (res.status === 403) throw new UpstreamError(source, "访问受限（403）", 403);
    if (res.status >= 500) throw new UpstreamError(source, `上游服务异常（${res.status}）`, res.status);
    throw new UpstreamError(source, `HTTP ${res.status}`, res.status);
  }
  return res;
}

/** 结果包装：每个数据源独立成功/失败，前端可逐项展示 */
export type SourceResult<T> =
  | { source: string; ok: true; ms: number; data: T }
  | { source: string; ok: false; ms: number; error: string; skipped?: boolean };

export async function settle<T>(source: string, fn: () => Promise<T | null>): Promise<SourceResult<T>> {
  const t0 = Date.now();
  try {
    const data = await fn();
    if (data === null) return { source, ok: false, ms: Date.now() - t0, error: "未配置", skipped: true };
    return { source, ok: true, ms: Date.now() - t0, data };
  } catch (e) {
    return { source, ok: false, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 基于 Cache API 的 JSON 缓存，key 为合成 URL；bypass=true 时绕过读取并覆写新值 */
export async function cached<T>(
  ctx: Pick<ExecutionContext, "waitUntil">,
  key: string,
  ttlSec: number,
  producer: () => Promise<T>,
  bypass = false,
): Promise<{ value: T; hit: boolean }> {
  const cache = caches.default;
  const req = new Request(`https://cache.netwof.internal/${encodeURIComponent(key)}`);
  if (!bypass) {
    const hit = await cache.match(req);
    if (hit) return { value: (await hit.json()) as T, hit: true };
  }
  const value = await producer();
  const res = new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttlSec}` },
  });
  ctx.waitUntil(cache.put(req, res));
  return { value, hit: false };
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 常量时间比较两个十六进制哈希 */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
