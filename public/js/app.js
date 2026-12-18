/** IPv6.dog 主前端入口：路由分发、竞态防护、双语切换、访客双栈识别、历史记录、快捷键与浅/深色主题 */
import { apiJson, esc } from "./api.js";
import { getLang, L, toggleLang } from "./i18n.js";
import { icon } from "./icons.js";
import { renderAboutView } from "./views/aboutView.js";
import { renderApiView } from "./views/apiView.js";
import { renderBatchView } from "./views/batchView.js";
import { renderBgpView } from "./views/bgpView.js";
import { renderFingerprintView } from "./views/fingerprintView.js";
import { renderIpView } from "./views/ipView.js";
import { renderLeakView } from "./views/leakView.js";
import { renderMonitorView } from "./views/monitorView.js";
import { renderNeighborsView } from "./views/neighborsView.js";
import { renderOutboundView } from "./views/outboundView.js";
import { renderProbeView } from "./views/probeView.js";

function getNavGroups() {
  return [
    {
      title: L("查询", "Lookup"),
      items: [
        { id: "ip", label: L("IP 诊断", "IP Diagnostics"), icon: "globe" },
        { id: "bgp", label: L("ASN 与前缀", "ASN & Prefix"), icon: "network" },
        { id: "batch", label: L("批量与反查", "Batch & rDNS"), icon: "list" },
      ],
    },
    {
      title: L("网络测试", "Network"),
      items: [
        { id: "outbound", label: L("出口分流", "Outbound Split"), icon: "compass" },
        { id: "probe", label: L("多地探测", "Global Probe"), icon: "activity" },
        { id: "monitors", label: L("服务器监控", "Monitors"), icon: "server" },
      ],
    },
    {
      title: L("安全与隐私", "Security & Privacy"),
      items: [
        { id: "leak", label: L("泄露检测", "Leak Tests"), icon: "shield" },
        { id: "fingerprint", label: L("环境指纹", "Fingerprint"), icon: "fingerprint" },
      ],
    },
    {
      title: L("社区与接口", "Community & API"),
      items: [
        { id: "neighbors", label: L("网上邻居", "Neighbors"), icon: "users" },
        { id: "api", label: L("接口与卡片", "API & Card"), icon: "code" },
        { id: "about", label: L("关于", "About"), icon: "info" },
      ],
    },
  ];
}

const HISTORY_KEY = "netwof_recent_ips";

function loadHistory() {
  try {
    const arr = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(arr) ? arr.slice(0, 6) : [];
  } catch {
    return [];
  }
}

async function detectPublicV4Fallback() {
  const probes = [
    fetch("https://api4.ipify.org?format=json", { signal: AbortSignal.timeout(3000) })
      .then((r) => r.json())
      .then((d) => d?.ip || Promise.reject()),
    fetch("https://cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(3000) })
      .then((r) => r.text())
      .then((t) => {
        const m = /^ip=(.+)$/m.exec(t);
        return m ? m[1].trim() : Promise.reject();
      }),
    fetch("https://ipv4_cu.itdog.cn/", { signal: AbortSignal.timeout(3000) })
      .then((r) => r.json())
      .then((d) => d?.ip || Promise.reject()),
  ];
  try {
    return await Promise.any(probes);
  } catch {
    return null;
  }
}

async function detectPublicV6() {
  try {
    const r = await fetch("https://api6.ipify.org?format=json", { signal: AbortSignal.timeout(2500) });
    const d = await r.json();
    return d?.ip && d.ip.includes(":") ? d.ip : null;
  } catch {
    return null;
  }
}

const state = {
  visitorIp: null,
  visitorV4: null,
  visitorV6: null,
  visitorReport: null,
  lastIpReport: null,
  ipCache: new Map(),
  history: loadHistory(),
  routeSeq: 0,
  cleanup: null,
  _visitorPromise: null,

  addHistory(ip) {
    if (!ip || ip === "127.0.0.1" || ip === "::1") return;
    this.history = [ip, ...this.history.filter((x) => x !== ip)].slice(0, 6);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history)); } catch {}
  },

  updateSidebarIp() {
    const el = document.getElementById("sidebar-ip");
    if (el) el.textContent = this.visitorIp || L("检测中…", "Detecting…");
  },

  initVisitor() {
    if (this._visitorPromise) return this._visitorPromise;
    this._visitorPromise = (async () => {
      try {
        const txt = (await fetch("/ip").then((r) => r.text())).trim();
        const isLocal = !txt || txt === "127.0.0.1" || txt === "::1" || txt.startsWith("192.168.") || txt.startsWith("10.");
        const [v4, v6] = await Promise.all([
          isLocal ? detectPublicV4Fallback() : (txt.includes(":") ? detectPublicV4Fallback() : Promise.resolve(txt)),
          txt.includes(":") && !isLocal ? Promise.resolve(txt) : detectPublicV6(),
        ]);
        this.visitorV4 = v4;
        this.visitorV6 = v6;
        this.visitorIp = (!isLocal ? txt : null) || v4 || v6 || txt || null;
      } catch {
        const [v4, v6] = await Promise.all([detectPublicV4Fallback(), detectPublicV6()]);
        this.visitorV4 = v4;
        this.visitorV6 = v6;
        this.visitorIp = v4 || v6 || null;
      }
      this.updateSidebarIp();
      return this.visitorIp;
    })();
    return this._visitorPromise;
  },

  async ensureVisitorReport() {
    if (this.visitorReport) return this.visitorReport;
    const ip = await this.initVisitor();
    if (!ip || ip === "127.0.0.1" || ip === "::1") return null;
    try {
      const res = await apiJson(`/api/ip/${encodeURIComponent(ip)}`);
      this.visitorReport = res.data;
      if (!this.lastIpReport) this.lastIpReport = res.data;
      return res.data;
    } catch {
      return null;
    }
  },
};

function renderChromeText() {
  document.title = L("IPv6.dog — IP 归属地、纯净度与网络诊断", "IPv6.dog — IP Intelligence, Risk & Network Diagnostics");
  const nav = document.getElementById("sidebar-nav");
  const activeRoute = parseHash().name;
  nav.innerHTML = getNavGroups().map((g) => `
    <div class="nav-group">
      <div class="nav-group-title">${esc(g.title)}</div>
      ${g.items.map((item) => `
        <a class="nav-item ${item.id === activeRoute ? "active" : ""}" href="#/${item.id}" data-route="${item.id}">
          ${icon(item.icon, 16)}
          <span>${esc(item.label)}</span>
        </a>
      `).join("")}
    </div>
  `).join("");

  const searchInput = document.getElementById("global-search-input");
  searchInput.placeholder = L(
    "输入 IPv4 / IPv6、域名、AS16509 或 CIDR，回车查询",
    "Enter IPv4 / IPv6, domain, AS16509 or CIDR",
  );
  const submitBtn = document.querySelector("#global-search-form button[type='submit']");
  if (submitBtn) submitBtn.textContent = L("查询", "Search");
  const myIpBtn = document.getElementById("btn-my-ip");
  if (myIpBtn) myIpBtn.textContent = L("本机 IP", "My IP");
  const langBtn = document.getElementById("btn-lang");
  if (langBtn) {
    langBtn.textContent = getLang() === "en" ? "中文" : "EN";
    langBtn.title = getLang() === "en" ? "切换为简体中文" : "Switch to English";
  }
  const vLabel = document.querySelector(".visitor-label");
  if (vLabel) vLabel.textContent = L("当前连接", "Connection");
  const vChip = document.getElementById("sidebar-visitor");
  if (vChip) vChip.title = L("点击诊断当前连接 IP", "Inspect current connection IP");
  state.updateSidebarIp();
}

function initChrome() {
  document.getElementById("brand-icon").innerHTML = icon("brand", 18);
  document.getElementById("search-icon").innerHTML = icon("search", 15);
  document.getElementById("btn-open-sidebar").innerHTML = icon("menu", 18);
  document.getElementById("btn-close-sidebar").innerHTML = icon("close", 18);
  document.getElementById("btn-github").innerHTML = icon("github", 17);

  const nav = document.getElementById("sidebar-nav");
  renderChromeText();

  // 语言切换
  document.getElementById("btn-lang").addEventListener("click", () => {
    toggleLang();
    renderChromeText();
    route();
  });

  // 主题切换：默认浅色（白天）模式，仅在用户手动切换后持久化偏好
  const saved = localStorage.getItem("netwof_theme_pref");
  const applyTheme = (t, persist = false) => {
    document.documentElement.setAttribute("data-theme", t);
    if (persist) localStorage.setItem("netwof_theme_pref", t);
    document.getElementById("btn-theme").innerHTML = icon(t === "dark" ? "sun" : "moon", 17);
    window.dispatchEvent(new CustomEvent("netwof:theme", { detail: { theme: t } }));
  };
  applyTheme(saved === "dark" ? "dark" : "light", false);
  document.getElementById("btn-theme").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark", true);
  });

  // 侧边栏当前连接可点击直达本机 IP 诊断
  const visitorChip = document.getElementById("sidebar-visitor");
  if (visitorChip) {
    visitorChip.style.cursor = "pointer";
    visitorChip.title = "点击诊断当前连接 IP";
    visitorChip.addEventListener("click", () => {
      document.getElementById("global-search-input").value = "";
      if (location.hash === "#/ip" || !location.hash) route();
      else location.hash = "#/ip";
    });
  }

  // 移动端抽屉
  const sidebar = document.getElementById("sidebar");
  const scrim = document.getElementById("sidebar-scrim");
  const setOpen = (v) => {
    sidebar.classList.toggle("open", v);
    scrim.classList.toggle("open", v);
  };
  document.getElementById("btn-open-sidebar").addEventListener("click", () => setOpen(true));
  document.getElementById("btn-close-sidebar").addEventListener("click", () => setOpen(false));
  scrim.addEventListener("click", () => setOpen(false));
  nav.addEventListener("click", (e) => {
    if (e.target.closest("a")) setOpen(false);
  });

  // 全局智能搜索 + 快捷键（按 / 聚焦，Esc 失焦）
  const searchForm = document.getElementById("global-search-form");
  const searchInput = document.getElementById("global-search-input");
  searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (!q) {
      location.hash = "#/ip";
      return;
    }
    if (/^(?:as)?\d+$/i.test(q) || q.includes("/")) {
      location.hash = `#/bgp?q=${encodeURIComponent(q)}`;
    } else {
      location.hash = `#/ip?q=${encodeURIComponent(q)}`;
    }
  });

  document.addEventListener("keydown", (e) => {
    const tag = (e.target?.tagName || "").toLowerCase();
    const inInput = tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable;
    if (e.key === "/" && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (e.key === "Escape" && document.activeElement === searchInput) {
      searchInput.blur();
    }
  });

  document.getElementById("btn-my-ip").addEventListener("click", () => {
    searchInput.value = "";
    if (location.hash === "#/ip" || !location.hash) route();
    else location.hash = "#/ip";
  });

  state.initVisitor();
}

function parseHash() {
  const raw = (location.hash || "#/ip").replace(/^#\/?/, "");
  const [pathPart, queryPart] = raw.split("?");
  const name = pathPart || "ip";
  const params = new URLSearchParams(queryPart || "");
  return { name, params };
}

function route() {
  if (typeof state.cleanup === "function") {
    try { state.cleanup(); } catch {}
    state.cleanup = null;
  }

  const seq = ++state.routeSeq;
  const isStale = () => state.routeSeq !== seq;

  const { name, params } = parseHash();
  const main = document.getElementById("app-main");

  document.querySelectorAll(".nav-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.route === name);
  });

  const q = params.get("q") || "";
  const searchInput = document.getElementById("global-search-input");
  if ((name === "ip" || name === "bgp") && q) searchInput.value = q;

  switch (name) {
    case "ip":
      renderIpView(main, state, q, false, isStale);
      break;
    case "bgp":
      renderBgpView(main, state, q, isStale);
      break;
    case "batch":
      renderBatchView(main);
      break;
    case "outbound":
      renderOutboundView(main, isStale);
      break;
    case "probe":
      state.cleanup = renderProbeView(main, state, params.get("target") || "");
      break;
    case "monitors":
      renderMonitorView(main, isStale);
      break;
    case "leak":
      renderLeakView(main, state, isStale);
      break;
    case "fingerprint":
      renderFingerprintView(main, state, isStale);
      break;
    case "neighbors":
      renderNeighborsView(main, isStale);
      break;
    case "api":
      renderApiView(main, state, params.get("ip") || "");
      break;
    case "about":
      renderAboutView(main);
      break;
    default:
      location.hash = "#/ip";
  }
  window.scrollTo({ top: 0 });
}

initChrome();
window.addEventListener("hashchange", route);
route();
