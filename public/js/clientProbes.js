/** 浏览器端实时网络与指纹探针（WebRTC / DNS 泄露 / 多出口分流 / 设备指纹与交叉一致性校验） */
import { apiJson } from "./api.js";

/* ---------------- 1. WebRTC 多 STUN 泄露检测 ---------------- */

export const STUN_SERVERS = [
  { name: "Cloudflare", region: "全球", url: "stun:stun.cloudflare.com:3478" },
  { name: "Google", region: "全球", url: "stun:stun.l.google.com:19302" },
  { name: "Twilio", region: "全球", url: "stun:global.stun.twilio.com:3478" },
  { name: "NextCloud", region: "全球", url: "stun:stun.nextcloud.com:3478" },
  { name: "Bilibili", region: "中国", url: "stun:stun.chat.bilibili.com:3478" },
  { name: "芒果 TV", region: "中国", url: "stun:stun.hitv.com:3478" },
  { name: "小米", region: "中国", url: "stun:stun.miwifi.com:3478" },
];

const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d{1,2})\.){3}(?:25[0-5]|2[0-4]\d|1?\d{1,2})\b/g;
const IPV6_RE = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b/gi;
const MDNS_RE = /\b[a-f0-9-]{8,}\.local\b/gi;

function isPrivateV4(ip) {
  return /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|0\.)/.test(ip);
}

function isPrivateV6(ip) {
  const s = ip.toLowerCase();
  return s === "::1" || s.startsWith("fe80:") || s.startsWith("fc") || s.startsWith("fd");
}

export function probeSingleStun(server, timeoutMs = 2600) {
  return new Promise((resolve) => {
    if (typeof RTCPeerConnection === "undefined") {
      resolve({ ...server, supported: false, publicIps: [], localIps: [], mdns: [], error: "浏览器不支持或已禁用 WebRTC" });
      return;
    }
    const pub = new Set();
    const loc = new Set();
    const mdns = new Set();
    let done = false;
    let pc;

    const finish = (err = null) => {
      if (done) return;
      done = true;
      try { pc?.close(); } catch {}
      resolve({
        ...server,
        supported: true,
        publicIps: [...pub],
        localIps: [...loc],
        mdns: [...mdns],
        error: err,
      });
    };

    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: server.url }] });
      pc.createDataChannel("netwof-probe");
      pc.onicecandidate = (e) => {
        if (!e.candidate) { finish(); return; }
        const cand = e.candidate.candidate || "";
        for (const m of cand.match(MDNS_RE) || []) mdns.add(m);
        for (const ip of cand.match(IPV4_RE) || []) {
          if (ip === "0.0.0.0") continue;
          (isPrivateV4(ip) ? loc : pub).add(ip);
        }
        for (const ip of cand.match(IPV6_RE) || []) {
          if (ip.length < 4) continue;
          (isPrivateV6(ip) ? loc : pub).add(ip.toLowerCase());
        }
      };
      pc.createOffer().then((o) => pc.setLocalDescription(o)).catch((e) => finish(e.message));
      setTimeout(() => finish(), timeoutMs);
    } catch (e) {
      finish(e.message || "初始化失败");
    }
  });
}

export async function runWebRtcLeakTest() {
  const rows = await Promise.all(STUN_SERVERS.map((s) => probeSingleStun(s)));
  const allPublic = [...new Set(rows.flatMap((r) => r.publicIps))];
  const allLocal = [...new Set(rows.flatMap((r) => r.localIps))];
  const allMdns = [...new Set(rows.flatMap((r) => r.mdns))];
  let geoMap = {};
  if (allPublic.length) {
    try {
      const b = await apiJson("/api/ip/batch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ips: allPublic }),
      });
      for (const item of b.data || []) geoMap[item.ip] = item;
    } catch {}
  }
  return { rows, allPublic, allLocal, allMdns, geoMap };
}

/* ---------------- 2. DNS 泄露检测 ---------------- */

function randSub(len = 12) {
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => (b % 36).toString(36)).join("");
}

async function fetchJsonQuiet(url, timeoutMs = 4500) {
  const res = await fetch(url, { mode: "cors", signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function runDnsLeakTest() {
  const resolvers = new Map(); // ip -> { ip, sources: Set, hintCountry, hintOrg }
  const add = (ip, source, hintCountry = "", hintOrg = "") => {
    if (!ip || typeof ip !== "string") return;
    if (!resolvers.has(ip)) {
      resolvers.set(ip, { ip, sources: new Set(), hintCountry, hintOrg });
    }
    const entry = resolvers.get(ip);
    entry.sources.add(source);
    if (!entry.hintCountry && hintCountry) entry.hintCountry = hintCountry;
    if (!entry.hintOrg && hintOrg) entry.hintOrg = hintOrg;
  };

  const tasks = [];
  // Surfshark DNS (3 次随机子域)
  for (let i = 0; i < 3; i++) {
    tasks.push(
      fetchJsonQuiet(`https://${randSub()}.ipv4.surfsharkdns.com/`)
        .then((obj) => {
          for (const [ip, v] of Object.entries(obj || {})) {
            add(ip, "Surfshark", v?.CountryCode || v?.Country || "", v?.ISP || "");
          }
        })
        .catch(() => {}),
    );
  }
  // Fastly debug_resolver (3 次)
  for (let i = 0; i < 3; i++) {
    tasks.push(
      fetchJsonQuiet(`https://${randSub()}.u.fastly-analytics.com/debug_resolver`)
        .then((obj) => {
          const info = obj?.dns_resolver_info;
          if (info?.ip) add(info.ip, "Fastly", info.cc || "", info.as_name || "");
        })
        .catch(() => {}),
    );
  }
  // BrowserLeaks DNS v4 & v6 (各 2 次)
  for (let i = 0; i < 2; i++) {
    tasks.push(
      fetchJsonQuiet(`https://${randSub()}.dns4.browserleaks.net/`)
        .then((obj) => {
          for (const [ip, arr] of Object.entries(obj || {})) {
            add(ip, "BrowserLeaks v4", Array.isArray(arr) ? arr[0] : "", Array.isArray(arr) ? arr[2] : "");
          }
        })
        .catch(() => {}),
    );
    tasks.push(
      fetchJsonQuiet(`https://${randSub()}.dns6.browserleaks.net/`)
        .then((obj) => {
          for (const [ip, arr] of Object.entries(obj || {})) {
            add(ip, "BrowserLeaks v6", Array.isArray(arr) ? arr[0] : "", Array.isArray(arr) ? arr[2] : "");
          }
        })
        .catch(() => {}),
    );
  }

  await Promise.allSettled(tasks);
  const ips = [...resolvers.keys()];
  let geoMap = {};
  if (ips.length) {
    try {
      const b = await apiJson("/api/ip/batch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ips }),
      });
      for (const item of b.data || []) geoMap[item.ip] = item;
    } catch {}
  }

  return ips.map((ip) => {
    const r = resolvers.get(ip);
    return {
      ip,
      sources: [...r.sources],
      hintCountry: r.hintCountry,
      hintOrg: r.hintOrg,
      geo: geoMap[ip] || null,
    };
  });
}

/* ---------------- 3. 多站点出口分流检测（IP Outbound） ---------------- */

const CF_TRACE_SITES = [
  { name: "Cloudflare", category: "国际基础", host: "cloudflare.com" },
  { name: "ChatGPT", category: "AI 服务", host: "chatgpt.com" },
  { name: "OpenAI", category: "AI 服务", host: "openai.com" },
  { name: "Claude.ai", category: "AI 服务", host: "claude.ai" },
  { name: "Claude.com", category: "AI 服务", host: "claude.com" },
  { name: "Perplexity", category: "AI 服务", host: "perplexity.ai" },
  { name: "GitLab", category: "开发平台", host: "gitlab.com" },
  { name: "Node.js", category: "开发平台", host: "nodejs.org" },
  { name: "OKX", category: "金融交易", host: "www.okx.com" },
  { name: "Qualcomm CN", category: "国内节点", host: "qualcomm.cn" },
];

async function probeCfTrace(site) {
  const t0 = performance.now();
  try {
    const res = await fetch(`https://${site.host}/cdn-cgi/trace`, {
      mode: "cors",
      signal: AbortSignal.timeout(4500),
    });
    const txt = await res.text();
    const map = {};
    for (const line of txt.split(/\r?\n/)) {
      const idx = line.indexOf("=");
      if (idx > 0) map[line.slice(0, idx)] = line.slice(idx + 1);
    }
    return {
      name: site.name,
      category: site.category,
      ok: Boolean(map.ip),
      ip: map.ip || null,
      colo: map.colo || null,
      loc: map.loc || null,
      warp: map.warp || null,
      ms: Math.round(performance.now() - t0),
    };
  } catch (e) {
    return { name: site.name, category: site.category, ok: false, ip: null, error: "不可达或超时", ms: Math.round(performance.now() - t0) };
  }
}

async function probeJsonIp(name, category, url, extractor) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { mode: "cors", signal: AbortSignal.timeout(4500) });
    const data = await res.json();
    const ip = extractor(data);
    return { name, category, ok: Boolean(ip), ip: ip || null, ms: Math.round(performance.now() - t0) };
  } catch {
    return { name, category, ok: false, ip: null, error: "不可达或被拦截", ms: Math.round(performance.now() - t0) };
  }
}

export async function runOutboundDetect() {
  const probes = [
    ...CF_TRACE_SITES.map(probeCfTrace),
    probeJsonIp("ipify IPv4", "纯 IPv4 出口", "https://api4.ipify.org?format=json", (d) => d.ip),
    probeJsonIp("ipify IPv6", "纯 IPv6 出口", "https://api6.ipify.org?format=json", (d) => d.ip),
    probeJsonIp("itdog IPv4", "国内分流", "https://ipv4_cu.itdog.cn/", (d) => d.ip),
    probeJsonIp("itdog IPv6", "国内分流", "https://ipv6_cu.itdog.cn/", (d) => d.ip),
  ];

  const rows = await Promise.all(probes);
  const uniqueIps = [...new Set(rows.map((r) => r.ip).filter(Boolean))];
  let geoMap = {};
  if (uniqueIps.length) {
    try {
      const b = await apiJson("/api/ip/batch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ips: uniqueIps }),
      });
      for (const item of b.data || []) geoMap[item.ip] = item;
    } catch {}
  }

  return rows.map((r) => ({ ...r, geo: r.ip ? geoMap[r.ip] || null : null }));
}

/* ---------------- 4. 浏览器指纹采集与交叉一致性校验 ---------------- */

async function sha256Short(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

async function getCanvasHash() {
  try {
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 50;
    const ctx = c.getContext("2d");
    ctx.textBaseline = "top";
    ctx.font = "14px -apple-system, Arial, sans-serif";
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(0, 0, 240, 50);
    ctx.fillStyle = "#1d1d1f";
    ctx.fillText("IPv6.dog Canvas FP 0123456789 中文", 6, 8);
    ctx.strokeStyle = "#0071e3";
    ctx.beginPath();
    ctx.arc(200, 25, 16, 0, Math.PI * 1.6);
    ctx.stroke();
    return await sha256Short(c.toDataURL());
  } catch {
    return "不可用";
  }
}

async function getWebGlInfo() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    if (!gl) return { vendor: "不可用", renderer: "不可用", hash: "不可用" };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const params = [vendor, renderer, gl.getParameter(gl.VERSION), gl.getParameter(gl.SHADING_LANGUAGE_VERSION)].join("|");
    return { vendor: String(vendor), renderer: String(renderer), hash: await sha256Short(params) };
  } catch {
    return { vendor: "不可用", renderer: "不可用", hash: "不可用" };
  }
}

async function getAudioHash() {
  try {
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC) return "不可用";
    const ctx = new AC(1, 4410, 44100);
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 1000;
    const comp = ctx.createDynamicsCompressor();
    osc.connect(comp);
    comp.connect(ctx.destination);
    osc.start(0);
    const buf = await ctx.startRendering();
    const ch = buf.getChannelData(0);
    let sum = 0;
    for (let i = 500; i < 1500; i++) sum += Math.abs(ch[i]);
    return await sha256Short(sum.toFixed(12));
  } catch {
    return "不可用";
  }
}

function detectFonts() {
  const testList = [
    "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "SimSun", "Segoe UI",
    "SF Pro Text", "Helvetica Neue", "Arial", "Roboto", "Noto Sans CJK SC", "Menlo", "Consolas",
  ];
  const base = "monospace";
  const span = document.createElement("span");
  span.style.cssText = "position:absolute;left:-9999px;font-size:32px;white-space:nowrap;";
  span.textContent = "mmmmmmmmmmlli中文测试";
  span.style.fontFamily = base;
  document.body.appendChild(span);
  const baseW = span.offsetWidth;
  const found = [];
  for (const f of testList) {
    span.style.fontFamily = `"${f}", ${base}`;
    if (span.offsetWidth !== baseW) found.push(f);
  }
  span.remove();
  return found;
}

export async function collectFingerprint(ipReport) {
  const [canvasHash, webgl, audioHash] = await Promise.all([
    getCanvasHash(),
    getWebGlInfo(),
    getAudioHash(),
  ]);
  const fonts = detectFonts();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "未知";
  const tzOffsetMin = -new Date().getTimezoneOffset();
  const languages = navigator.languages ? [...navigator.languages] : [navigator.language];
  const uaData = navigator.userAgentData
    ? {
        platform: navigator.userAgentData.platform,
        mobile: navigator.userAgentData.mobile,
        brands: (navigator.userAgentData.brands || []).map((b) => `${b.brand} ${b.version}`).join(", "),
      }
    : null;

  const composite = await sha256Short(
    [canvasHash, webgl.hash, audioHash, screen.width, screen.height, window.devicePixelRatio, tz, languages.join(",")].join("|"),
  );

  // 交叉一致性校验（ping0 环境检测核心规则）
  const audits = [];
  const ipTz = ipReport?.geo?.timezone;
  const ipCountry = ipReport?.geo?.country_code;

  if (ipTz) {
    const match = ipTz === tz;
    audits.push({
      item: "IP 时区与系统时区",
      ok: match,
      detail: match ? `一致（${tz}）` : `不一致：IP 为 ${ipTz}，浏览器为 ${tz}`,
    });
  }

  if (ipCountry) {
    const langStr = languages.join(",").toLowerCase();
    const hasZh = langStr.includes("zh");
    const isCnRegion = ["CN", "HK", "TW", "MO", "SG"].includes(ipCountry);
    const mismatch = !isCnRegion && hasZh && !langStr.includes("en");
    audits.push({
      item: "IP 国家与浏览器语言",
      ok: !mismatch,
      detail: mismatch
        ? `IP 位于 ${ipCountry}，但浏览器仅声明中文语言（${languages.join(", ")}）`
        : `IP 位于 ${ipCountry}，语言列表：${languages.join(", ")}`,
    });
  }

  const ua = navigator.userAgent;
  const uaClaimsMac = /Macintosh|Mac OS X/i.test(ua);
  const uaClaimsWin = /Windows/i.test(ua);
  const plat = (uaData?.platform || navigator.platform || "").toLowerCase();
  const osMismatch = (uaClaimsMac && plat.includes("win")) || (uaClaimsWin && plat.includes("mac"));
  audits.push({
    item: "User-Agent 与系统平台",
    ok: !osMismatch,
    detail: osMismatch ? `UA 与平台声明冲突（${navigator.platform}）` : `一致（${uaData?.platform || navigator.platform}）`,
  });

  const isHeadless = Boolean(navigator.webdriver) || /HeadlessChrome/i.test(ua);
  audits.push({
    item: "自动化 / WebDriver 特征",
    ok: !isHeadless,
    detail: isHeadless ? "检测到 webdriver 或无头浏览器标识" : "未检测到自动化标记",
  });

  const hasChineseFont = fonts.some((f) => ["PingFang SC", "Microsoft YaHei", "SimSun", "Hiragino Sans GB", "Noto Sans CJK SC"].includes(f));
  audits.push({
    item: "系统字体环境",
    ok: true,
    detail: `检测到 ${fonts.length} 种常见字体${hasChineseFont ? "（含中文字体）" : "（无中文字体）"}`,
  });

  return {
    visitorId: composite,
    canvasHash,
    webgl,
    audioHash,
    timezone: tz,
    tzOffset: `UTC${tzOffsetMin >= 0 ? "+" : ""}${(tzOffsetMin / 60).toFixed(1)}`,
    languages,
    userAgent: ua,
    uaData,
    platform: navigator.platform,
    screen: `${screen.width} × ${screen.height}（DPR ${window.devicePixelRatio || 1}，${screen.colorDepth} bit）`,
    hardware: `${navigator.hardwareConcurrency || "—"} 核 CPU${navigator.deviceMemory ? ` · ${navigator.deviceMemory} GB 内存` : ""}`,
    touchPoints: navigator.maxTouchPoints ?? 0,
    cookiesEnabled: navigator.cookieEnabled,
    dnt: navigator.doNotTrack || "未设置",
    webdriver: Boolean(navigator.webdriver),
    fonts,
    audits,
  };
}
