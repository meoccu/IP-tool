/** 全站中英文双语模块（默认简体中文，支持顶栏一键切换） */

const STORAGE_KEY = "ipv6dog_lang";

let currentLang = localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "zh";
document.documentElement.lang = currentLang === "en" ? "en" : "zh-CN";

export function getLang() {
  return currentLang;
}

export function isEn() {
  return currentLang === "en";
}

export function setLang(lang) {
  currentLang = lang === "en" ? "en" : "zh";
  localStorage.setItem(STORAGE_KEY, currentLang);
  document.documentElement.lang = currentLang === "en" ? "en" : "zh-CN";
  window.dispatchEvent(new CustomEvent("ipv6dog:lang", { detail: { lang: currentLang } }));
}

export function toggleLang() {
  setLang(currentLang === "en" ? "zh" : "en");
  return currentLang;
}

/** 内联双语快捷函数：L("中文", "English") */
export function L(zh, en) {
  return currentLang === "en" ? en : zh;
}

/** 后端中文枚举值 → 英文映射（用于英文模式下自然展示后端返回字段） */
const VALUE_EN = {
  "极度纯净": "Ultra Clean",
  "纯净": "Clean",
  "中性": "Neutral",
  "轻度风险": "Low Risk",
  "中度风险": "Moderate Risk",
  "极度风险": "High Risk",

  "家庭宽带": "Residential",
  "机房 IP": "Datacenter",
  "商业宽带": "Business",
  "教育网": "Education",
  "政府机构": "Government",
  "移动网络": "Mobile",
  "卫星网络": "Satellite",
  "未知": "Unknown",
  "住宅/商业宽带": "Residential / Business",
  "代理节点": "Proxy",

  "原生 IP": "Native IP",
  "广播 IP": "Broadcast IP",
  "待确认": "Unconfirmed",

  "无代理特征": "Direct",
  "Tor 出口": "Tor Exit",
  "VPN": "VPN",
  "公开代理": "Public Proxy",
  "家宽代理": "Residential Proxy",
  "公司代理": "Corporate Proxy",
  "爬虫节点": "Crawler",

  "适合": "Recommended",
  "一般": "Fair",
  "不建议": "Avoid",

  "TikTok / 短视频": "TikTok / Short Video",
  "跨境电商": "Cross-border E-commerce",
  "社媒运营": "Social Media",
  "AI 服务（ChatGPT / Claude）": "AI Services (ChatGPT / Claude)",
  "流媒体解锁": "Streaming",
  "银行与支付": "Banking & Payments",

  "数据中心 / 机房 IP": "Datacenter / Hosting IP",
  "非原生（广播 IP）": "Non-native (Broadcast IP)",
  "商业 VPN 出口": "Commercial VPN Exit",
  "代理节点特征": "Proxy Characteristics",
  "爬虫特征": "Crawler Signature",
  "历史滥用记录": "Abuse History",
  "AbuseIPDB 举报置信度": "AbuseIPDB Confidence",
  "ASN 自动化流量占比偏高": "High ASN Bot Traffic",
  "多设备共享出口": "High Shared Exit",

  "Cloudflare 边缘": "Cloudflare Edge",
  "机房 / IDC": "Datacenter",
  "代理": "Proxy",
  "爬虫": "Crawler",
  "历史滥用": "Abuser",
  "Anycast 任播": "Anycast",

  "私有地址": "Private Range",
  "环回地址": "Loopback",
  "链路本地": "Link-Local",
  "运营商级 NAT": "CGNAT",
  "保留地址": "Reserved",
  "未指定地址": "Unspecified",
};

export function trVal(s) {
  if (!s || currentLang !== "en") return s;
  if (VALUE_EN[s]) return VALUE_EN[s];
  if (s.startsWith("命中 ") && s.endsWith(" 个 DNSBL 黑名单")) {
    const n = /\d+/.exec(s)?.[0] || "";
    return `Listed on ${n} DNSBL(s)`;
  }
  if (s.includes("1 - 10（低共享）")) return "1 - 10 (Low sharing)";
  if (s.includes("本站记录 1（机房段）")) return "1 observed here (Datacenter range)";
  if (s.includes("本站记录 1（代理节点")) return "1 observed here (Proxy node)";
  if (s.startsWith("近 30 天观测")) {
    const n = /\d+/.exec(s.slice(5))?.[0] || "1";
    return `${n} devices observed in 30d`;
  }
  return s;
}
