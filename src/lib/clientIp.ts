/** 访客 IP 提取与限流封装 */
import type { Context } from "hono";
import type { AppEnv, HonoEnv } from "../env";
import { parseIP, specialRange } from "./ip";

export function getClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp && parseIP(cfIp)) return parseIP(cfIp)!.text;

  const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff && parseIP(xff)) return parseIP(xff)!.text;

  return "127.0.0.1";
}

export function isLocalDevIp(ip: string): boolean {
  const p = parseIP(ip);
  return !p || Boolean(specialRange(p));
}

export async function checkRateLimit(
  limiter: RateLimit | undefined,
  key: string,
): Promise<{ allowed: boolean }> {
  if (!limiter) return { allowed: true };
  try {
    const res = await limiter.limit({ key });
    return { allowed: res.success };
  } catch {
    return { allowed: true };
  }
}

export async function enforceRateLimit(
  c: Context<HonoEnv>,
  kind: "lookup" | "write",
): Promise<Response | null> {
  const ip = getClientIp(c.req.raw);
  const env: AppEnv = c.env;
  const limiter = kind === "write" ? env.RL_WRITE : env.RL_LOOKUP;
  const { allowed } = await checkRateLimit(limiter, `${kind}:${ip}`);
  if (!allowed) {
    return c.json({ ok: false, error: "请求过于频繁，请稍后再试" }, 429);
  }
  return null;
}
