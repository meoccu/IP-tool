/** 可选密钥：未配置时对应数据源自动跳过。用 `wrangler secret put` 设置。 */
export interface Secrets {
  IPINFO_TOKEN?: string;
  IPAPIIS_KEY?: string;
  ABUSEIPDB_KEY?: string;
  CF_API_TOKEN?: string;
  GLOBALPING_TOKEN?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITEKEY?: string;
}

export type AppEnv = Env & Secrets;

export type HonoEnv = { Bindings: AppEnv };
