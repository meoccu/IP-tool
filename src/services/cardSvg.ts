/** 苹果极简风格 SVG IP 信息签名卡片生成器（无渐变、无 Emoji、1px 细线） */
import type { FullIpReport } from "./ipLookup";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderIpCardSvg(report: FullIpReport, theme: "light" | "dark" = "light"): string {
  const dark = theme === "dark";
  const bg = dark ? "#161618" : "#FFFFFF";
  const border = dark ? "#2C2C2E" : "#E5E5EA";
  const divider = dark ? "#262629" : "#EFEFF4";
  const textPrimary = dark ? "#F5F5F7" : "#1D1D1F";
  const textSecondary = dark ? "#98989D" : "#6E6E73";
  const riskColor =
    report.risk.score <= 25
      ? dark ? "#30D158" : "#248A3D"
      : report.risk.score <= 55
        ? dark ? "#FF9F0A" : "#B25000"
        : dark ? "#FF453A" : "#D70015";

  const locParts = [report.geo.country || report.geo.country_code, report.geo.region, report.geo.city]
    .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i);
  const location = locParts.join(" · ") || "未知位置";
  const asnStr = report.network.asn ? `AS${report.network.asn}` : "AS —";
  const orgStr = (report.network.org || report.network.isp || "未知运营商").slice(0, 34);
  const scorePct = Math.max(0, Math.min(100, report.risk.score));
  const barW = Math.round((scorePct / 100) * 124);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="480" height="168" viewBox="0 0 480 168" role="img" aria-label="${esc(report.ip)}">
  <rect x="0.5" y="0.5" width="479" height="167" rx="12" fill="${bg}" stroke="${border}" stroke-width="1"/>
  <text x="24" y="38" fill="${textPrimary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Mono', Menlo, monospace" font-size="20" font-weight="600">${esc(report.ip)}</text>
  <text x="456" y="36" text-anchor="end" fill="${riskColor}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="13" font-weight="600">${scorePct}% · ${esc(report.risk.grade)}</text>

  <line x1="24" y1="54" x2="456" y2="54" stroke="${divider}" stroke-width="1"/>

  <text x="24" y="78" fill="${textSecondary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="11">归属地</text>
  <text x="84" y="78" fill="${textPrimary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="12.5">${esc(location.slice(0, 38))}</text>

  <text x="24" y="102" fill="${textSecondary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="11">运营商</text>
  <text x="84" y="102" fill="${textPrimary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="12.5">${esc(asnStr)} · ${esc(orgStr)}</text>

  <text x="24" y="126" fill="${textSecondary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="11">属性</text>
  <text x="84" y="126" fill="${textPrimary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="12.5">${esc(report.risk.usageType)} · ${esc(report.risk.nativeLabel)} · ${esc(report.risk.proxyType)}</text>

  <line x1="24" y1="140" x2="456" y2="140" stroke="${divider}" stroke-width="1"/>

  <text x="24" y="156" fill="${textSecondary}" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="10.5">IPv6.dog · IP 诊断</text>
  <rect x="332" y="149" width="124" height="5" rx="2.5" fill="${divider}"/>
  <rect x="332" y="149" width="${Math.max(4, barW)}" height="5" rx="2.5" fill="${riskColor}"/>
</svg>`;
}
