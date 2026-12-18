/** 透明化 IP 风险评分、属性识别与适用场景评估引擎 */
import type { IpApiComRaw, IpApiIsRaw, IpInfoRaw } from "../sources/geo";
import type { AbuseIpDbResult, DnsblHit, PeeringDbNet, RadarBotClass } from "../sources/network";

export type PurityGrade =
  | "极度纯净"
  | "纯净"
  | "中性"
  | "轻度风险"
  | "中度风险"
  | "极度风险";

export type IpUsageType =
  | "家庭宽带"
  | "机房 IP"
  | "商业宽带"
  | "教育网"
  | "政府机构"
  | "移动网络"
  | "卫星网络"
  | "未知";

export type ProxyType =
  | "无代理特征"
  | "Tor 出口"
  | "VPN"
  | "公开代理"
  | "家宽代理"
  | "公司代理"
  | "爬虫节点";

export interface RiskFactor {
  key: string;
  label: string;
  delta: number;
  detail: string;
}

export interface ScenarioAdvice {
  key: string;
  name: string;
  level: "适合" | "一般" | "不建议";
  reason: string;
}

export interface RiskAssessment {
  score: number;
  grade: PurityGrade;
  isNative: boolean | null;
  nativeLabel: "原生 IP" | "广播 IP" | "待确认";
  rirCountry: string | null;
  geoCountry: string | null;
  usageType: IpUsageType;
  proxyType: ProxyType;
  flags: {
    hosting: boolean;
    proxy: boolean;
    vpn: boolean;
    tor: boolean;
    mobile: boolean;
    satellite: boolean;
    crawler: boolean;
    abuser: boolean;
    anycast: boolean;
  };
  dnsblListedCount: number;
  sharedUsers: {
    observed30d: number;
    label: string;
  };
  factors: RiskFactor[];
  scenarios: ScenarioAdvice[];
}

export interface RiskInputs {
  ipApiCom?: IpApiComRaw | null;
  ipInfo?: IpInfoRaw | null;
  ipApiIs?: IpApiIsRaw | null;
  abuseIpDb?: AbuseIpDbResult | null;
  peeringDb?: PeeringDbNet | null;
  radarBot?: RadarBotClass | null;
  dnsbl: DnsblHit[];
  isTorList: boolean;
  rirCountry: string | null;
  geoCountry: string | null;
  observedDevices30d: number;
  orgText?: string | null;
}

const HOSTING_KEYWORDS =
  /\b(amazon|aws|google cloud|gcp|microsoft|azure|digitalocean|linode|akamai|vultr|hetzner|ovh|oracle|alibaba|aliyun|tencent|huawei cloud|cloudflare|choopa|datacamp|m247|leaseweb|contabo|racknerd|bandwagon|hostinger|scaleway|upcloud|kamatera|gcore|zenlayer|cogent|psychz|quadranet|sharktech)\b/i;

const EDU_KEYWORDS = /\b(university|college|school|institute|edu|academic|cern|cernet)\b/i;
const GOV_KEYWORDS = /\b(government|ministry|federal|municipal|gov|military)\b/i;
const ISP_KEYWORDS =
  /\b(telecom|unicom|mobile|comcast|verizon|at&t|charter|spectrum|cox|ntt|kddi|softbank|bt\b|virgin media|deutsche telekom|vodafone|orange|telefonica|rogers|bell canada|telstra|singtel|hkt|chunghwa|sk broadband|kt corporation|lg uplus)\b/i;

function classifyUsageType(input: RiskInputs, hosting: boolean, mobile: boolean, satellite: boolean): IpUsageType {
  if (satellite) return "卫星网络";
  if (mobile) return "移动网络";

  const rawTypes = [
    input.ipApiIs?.company?.type,
    input.ipApiIs?.asn?.type,
    input.ipInfo?.company?.type,
    input.ipInfo?.asn?.type,
    input.abuseIpDb?.usageType,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const org = [
    input.orgText,
    input.ipApiCom?.org,
    input.ipApiCom?.isp,
    input.ipApiIs?.company?.name,
    input.ipApiIs?.asn?.org,
    input.peeringDb?.info_type,
  ]
    .filter(Boolean)
    .join(" ");

  if (rawTypes.includes("education") || EDU_KEYWORDS.test(org)) return "教育网";
  if (rawTypes.includes("government") || GOV_KEYWORDS.test(org)) return "政府机构";
  if (rawTypes.includes("hosting") || hosting || HOSTING_KEYWORDS.test(org)) return "机房 IP";
  if (rawTypes.includes("business") || rawTypes.includes("commercial") || rawTypes.includes("enterprise")) {
    return "商业宽带";
  }
  if (rawTypes.includes("isp") || rawTypes.includes("fixed line") || ISP_KEYWORDS.test(org)) {
    return "家庭宽带";
  }
  if (input.peeringDb?.info_type === "Cable/DSL/ISP") return "家庭宽带";
  if (input.peeringDb?.info_type === "Content" || input.peeringDb?.info_type === "Network Services") {
    return "机房 IP";
  }
  return "未知";
}

function classifyProxyType(
  usageType: IpUsageType,
  flags: RiskAssessment["flags"],
): ProxyType {
  if (flags.tor) return "Tor 出口";
  if (flags.vpn) return "VPN";
  if (flags.crawler) return "爬虫节点";
  if (flags.proxy) {
    if (usageType === "家庭宽带" || usageType === "移动网络") return "家宽代理";
    if (usageType === "商业宽带") return "公司代理";
    return "公开代理";
  }
  return "无代理特征";
}

function gradeFromScore(score: number): PurityGrade {
  if (score <= 10) return "极度纯净";
  if (score <= 25) return "纯净";
  if (score <= 45) return "中性";
  if (score <= 65) return "轻度风险";
  if (score <= 80) return "中度风险";
  return "极度风险";
}

function sharedLabel(observed30d: number, hosting: boolean, proxy: boolean): string {
  if (observed30d <= 1) {
    if (proxy) return "本站记录 1（代理节点，实际共享人数可能较高）";
    if (hosting) return "本站记录 1（机房段）";
    return "1 - 10（低共享）";
  }
  if (observed30d <= 10) return `近 30 天观测 ${observed30d} 台设备（较低）`;
  if (observed30d <= 50) return `近 30 天观测 ${observed30d} 台设备（中等）`;
  return `近 30 天观测 ${observed30d} 台设备（高共享）`;
}

function buildScenarios(
  score: number,
  usageType: IpUsageType,
  isNative: boolean | null,
  flags: RiskAssessment["flags"],
): ScenarioAdvice[] {
  const isRes = usageType === "家庭宽带" || usageType === "移动网络";
  const badAnon = flags.tor || flags.proxy || flags.vpn;

  const tiktok: ScenarioAdvice =
    isRes && isNative === true && score <= 25 && !badAnon
      ? { key: "tiktok", name: "TikTok / 短视频", level: "适合", reason: "原生住宅/移动网络且风控值低" }
      : score <= 45 && !flags.tor && !flags.hosting
        ? { key: "tiktok", name: "TikTok / 短视频", level: "一般", reason: isNative === false ? "非原生广播 IP，推荐权重可能受限" : "存在一定共享或商业属性" }
        : { key: "tiktok", name: "TikTok / 短视频", level: "不建议", reason: flags.hosting ? "机房 IP 易触发限流或验证" : "代理/风控特征明显" };

  const ecom: ScenarioAdvice =
    (isRes || usageType === "商业宽带") && score <= 30 && !badAnon
      ? { key: "ecommerce", name: "跨境电商", level: "适合", reason: "住宅或商业宽带，滥用记录少" }
      : score <= 55 && !flags.tor && !flags.abuser
        ? { key: "ecommerce", name: "跨境电商", level: "一般", reason: "机房或广播段，新账号注册需谨慎" }
        : { key: "ecommerce", name: "跨境电商", level: "不建议", reason: "高风险或命中黑名单/代理库" };

  const social: ScenarioAdvice =
    score <= 30 && !badAnon && !flags.hosting
      ? { key: "social", name: "社媒运营", level: "适合", reason: "IP 纯净度高，登录风控低" }
      : score <= 55 && !flags.tor
        ? { key: "social", name: "社媒运营", level: "一般", reason: "可能出现额外短信或图形验证" }
        : { key: "social", name: "社媒运营", level: "不建议", reason: "高风险或明显代理/机房特征" };

  const ai: ScenarioAdvice =
    score <= 35 && !flags.tor && !flags.abuser
      ? { key: "ai", name: "AI 服务（ChatGPT / Claude）", level: "适合", reason: "风控值较低，较少触发挑战或降级" }
      : score <= 60 && !flags.tor
        ? { key: "ai", name: "AI 服务（ChatGPT / Claude）", level: "一般", reason: flags.hosting ? "常见云厂商段，高峰期易遇挑战" : "中等风险，建议保持单一出口" }
        : { key: "ai", name: "AI 服务（ChatGPT / Claude）", level: "不建议", reason: "高风控或 Tor/滥用节点，易被拦截" };

  const stream: ScenarioAdvice =
    isNative === true && !flags.hosting && !badAnon
      ? { key: "streaming", name: "流媒体解锁", level: "适合", reason: "原生非机房 IP，版权库识别一致" }
      : isNative === true && score <= 50
        ? { key: "streaming", name: "流媒体解锁", level: "一般", reason: "原生但属机房/商业段，部分平台会屏蔽" }
        : { key: "streaming", name: "流媒体解锁", level: "不建议", reason: isNative === false ? "广播 IP 易被识别为跨区" : "代理或高风险段易受限" };

  const finance: ScenarioAdvice =
    isRes && isNative === true && score <= 20 && !badAnon
      ? { key: "finance", name: "银行与支付", level: "适合", reason: "纯净原生家宽，触发 3DS/风控概率低" }
      : score <= 40 && !badAnon
        ? { key: "finance", name: "银行与支付", level: "一般", reason: "非住宅或非原生，大额支付可能二次核验" }
        : { key: "finance", name: "银行与支付", level: "不建议", reason: "机房、代理或高风控 IP 易拒付" };

  return [tiktok, ecom, social, ai, stream, finance];
}

export function assessRisk(input: RiskInputs): RiskAssessment {
  const factors: RiskFactor[] = [];
  let score = 0;

  const hosting = Boolean(
    input.ipApiCom?.hosting ||
      input.ipApiIs?.is_datacenter ||
      input.ipInfo?.privacy?.hosting ||
      HOSTING_KEYWORDS.test([input.orgText, input.ipApiCom?.org, input.ipApiCom?.isp].filter(Boolean).join(" ")),
  );
  const tor = Boolean(input.isTorList || input.ipApiIs?.is_tor || input.ipInfo?.privacy?.tor || input.abuseIpDb?.isTor);
  const vpn = Boolean(input.ipApiIs?.is_vpn || input.ipInfo?.privacy?.vpn);
  const proxy = Boolean(input.ipApiCom?.proxy || input.ipApiIs?.is_proxy || input.ipInfo?.privacy?.proxy);
  const mobile = Boolean(input.ipApiCom?.mobile || input.ipApiIs?.is_mobile);
  const satellite = Boolean(input.ipApiIs?.is_satellite);
  const crawler = Boolean(input.ipApiIs?.is_crawler);
  const abuser = Boolean(input.ipApiIs?.is_abuser);
  const anycast = Boolean(input.ipInfo?.anycast);

  const flags = { hosting, proxy, vpn, tor, mobile, satellite, crawler, abuser, anycast };
  const usageType = classifyUsageType(input, hosting, mobile, satellite);
  const proxyType = classifyProxyType(usageType, flags);

  const rir = input.rirCountry?.toUpperCase() ?? null;
  const geo = input.geoCountry?.toUpperCase() ?? null;
  const isNative = rir && geo ? rir === geo : null;
  const nativeLabel = isNative === true ? "原生 IP" : isNative === false ? "广播 IP" : "待确认";

  // 1. 机房 / IDC
  if (hosting) {
    score += 22;
    factors.push({ key: "hosting", label: "数据中心 / 机房 IP", delta: 22, detail: "归属云厂商或托管机房，而非居民宽带" });
  }
  // 2. 广播 IP（注册国与实际位置不同）
  if (isNative === false) {
    score += 10;
    factors.push({
      key: "broadcast",
      label: "非原生（广播 IP）",
      delta: 10,
      detail: `RIR 注册国 ${rir} 与实际地理定位 ${geo} 不一致`,
    });
  }
  // 3. 代理 / VPN / Tor
  if (tor) {
    score += 45;
    factors.push({ key: "tor", label: "Tor 出口节点", delta: 45, detail: "命中 Tor 官方出口节点列表或情报库" });
  } else {
    if (vpn) {
      score += 28;
      factors.push({
        key: "vpn",
        label: "商业 VPN 出口",
        delta: 28,
        detail: input.ipApiIs?.vpn?.service ? `识别为 ${input.ipApiIs.vpn.service}` : "检测到 VPN 服务商特征",
      });
    }
    if (proxy) {
      score += 24;
      factors.push({ key: "proxy", label: "代理节点特征", delta: 24, detail: "上游数据库标记为公开代理或转发节点" });
    }
  }
  // 4. 爬虫 / 已知滥用
  if (crawler) {
    score += 12;
    factors.push({ key: "crawler", label: "爬虫特征", delta: 12, detail: "命中已知自动化爬虫/采集节点" });
  }
  if (abuser) {
    score += 20;
    factors.push({ key: "abuser", label: "历史滥用记录", delta: 20, detail: "ipapi.is 标记为滥用源" });
  }
  // 5. DNSBL 黑名单
  const listed = input.dnsbl.filter((d) => d.listed);
  if (listed.length > 0) {
    const delta = Math.min(35, listed.length * 14);
    score += delta;
    factors.push({
      key: "dnsbl",
      label: `命中 ${listed.length} 个 DNSBL 黑名单`,
      delta,
      detail: listed.map((d) => d.list).join("、"),
    });
  }
  // 6. AbuseIPDB（若配置）
  if (input.abuseIpDb && input.abuseIpDb.abuseConfidenceScore > 0) {
    const delta = Math.round(input.abuseIpDb.abuseConfidenceScore * 0.35);
    if (delta > 0) {
      score += delta;
      factors.push({
        key: "abuseipdb",
        label: "AbuseIPDB 举报置信度",
        delta,
        detail: `${input.abuseIpDb.abuseConfidenceScore}%（近 90 天 ${input.abuseIpDb.totalReports} 次举报）`,
      });
    }
  }
  // 7. ASN 机器人流量比（Cloudflare Radar 若配置）
  if (input.radarBot && input.radarBot.bot >= 60) {
    const delta = input.radarBot.bot >= 85 ? 15 : 8;
    score += delta;
    factors.push({
      key: "radar_bot",
      label: "ASN 自动化流量占比偏高",
      delta,
      detail: `近 7 天机器流量占比 ${input.radarBot.bot.toFixed(1)}%`,
    });
  }
  // 8. 共享人数偏高
  if (input.observedDevices30d >= 20) {
    const delta = input.observedDevices30d >= 100 ? 14 : 7;
    score += delta;
    factors.push({
      key: "shared",
      label: "多设备共享出口",
      delta,
      detail: `本站近 30 天观测到 ${input.observedDevices30d} 台不同设备使用此 IP`,
    });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade = gradeFromScore(score);

  return {
    score,
    grade,
    isNative,
    nativeLabel,
    rirCountry: rir,
    geoCountry: geo,
    usageType,
    proxyType,
    flags,
    dnsblListedCount: listed.length,
    sharedUsers: {
      observed30d: input.observedDevices30d,
      label: sharedLabel(input.observedDevices30d, hosting, proxy || vpn || tor),
    },
    factors,
    scenarios: buildScenarios(score, usageType, isNative, flags),
  };
}
