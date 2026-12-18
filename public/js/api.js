/** 通用请求、剪贴板、导出、SVG 图表与 DawnUI 交互辅助模块 */
import { L } from "./i18n.js";

export function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function apiJson(path, init = {}) {
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
  }
  return data;
}

export function toast(msg) {
  const host = document.getElementById("toast-host");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

export async function copyText(text, label = "已复制") {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast(label);
  }
}

export function downloadFile(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatTime(tsSec) {
  if (!tsSec) return "—";
  const d = new Date(tsSec * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getOwnerToken() {
  const key = "netwof_owner_token";
  let t = localStorage.getItem(key);
  if (!t || t.length < 12) {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    t = [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(key, t);
  }
  return t;
}

export function setOwnerToken(t) {
  localStorage.setItem("netwof_owner_token", t.trim());
}

/** 生成匿名设备哈希（用于共享人数统计） */
export async function getDeviceHash() {
  const raw = [
    navigator.userAgent,
    navigator.language,
    screen.width,
    screen.height,
    screen.colorDepth,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    navigator.hardwareConcurrency || "",
  ].join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

/** 风险分值语义色 */
export function riskColorVar(score) {
  if (score <= 25) return "var(--ok)";
  if (score <= 55) return "var(--warn)";
  return "var(--danger)";
}

/** 苹果极简风格交互式坐标地图（ArcGIS Light/Dark Gray Canvas 底图 + 地名标注层，随主题自动切换） */
export function mountGeoMap(container, { lat, lon, label = "", geoSources = [] }) {
  const hasCoord = typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon);
  if (!hasCoord) {
    container.innerHTML = `<div class="map-frame"><div class="muted" style="padding:36px 0;text-align:center;">暂无坐标数据</div></div>`;
    return () => {};
  }

  container.innerHTML = `
    <div class="map-frame">
      <div class="geo-map-canvas"></div>
      <div class="geo-map-foot">
        <span class="mono">${lat.toFixed(4)}, ${lon.toFixed(4)}${label ? ` · ${esc(label)}` : ""}</span>
        <span>${L("滚轮不劫持页面，可拖动或点按左上角缩放", "Drag to pan or use +/- controls to zoom")}</span>
      </div>
    </div>
  `;

  const el = container.querySelector(".geo-map-canvas");
  if (typeof window.L === "undefined") {
    el.innerHTML = `<div class="muted" style="padding:36px 0;text-align:center;">地图脚本未加载</div>`;
    return () => {};
  }

  const Leaflet = window.L;
  const map = Leaflet.map(el, {
    center: [lat, lon],
    zoom: 9,
    minZoom: 2,
    maxZoom: 15,
    scrollWheelZoom: false,
    attributionControl: true,
  });
  map.attributionControl.setPrefix(false);

  let baseLayer = null;
  let refLayer = null;
  const applyTiles = (theme) => {
    if (baseLayer) map.removeLayer(baseLayer);
    if (refLayer) map.removeLayer(refLayer);
    const isDark = theme === "dark";
    const baseName = isDark ? "World_Dark_Gray_Base" : "World_Light_Gray_Base";
    const refName = isDark ? "World_Dark_Gray_Reference" : "World_Light_Gray_Reference";
    baseLayer = Leaflet.tileLayer(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${baseName}/MapServer/tile/{z}/{y}/{x}`,
      { maxZoom: 16, attribution: "Tiles &copy; Esri" },
    ).addTo(map);
    refLayer = Leaflet.tileLayer(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${refName}/MapServer/tile/{z}/{y}/{x}`,
      { maxZoom: 16, pane: "overlayPane" },
    ).addTo(map);
  };
  applyTiles(document.documentElement.getAttribute("data-theme") || "light");

  // 城市级 IP 定位范围圆 + 苹果蓝中心点
  Leaflet.circle([lat, lon], {
    radius: 12000,
    color: "#0071e3",
    weight: 1,
    opacity: 0.45,
    fillColor: "#0071e3",
    fillOpacity: 0.08,
  }).addTo(map);

  Leaflet.circleMarker([lat, lon], {
    radius: 6,
    color: "#ffffff",
    weight: 2,
    fillColor: "#0071e3",
    fillOpacity: 1,
  })
    .addTo(map)
    .bindTooltip(label || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, { direction: "top", offset: [0, -6] });

  // 若多源库给出不同坐标，以淡灰小点标出对比
  for (const s of geoSources) {
    if (!s.ok || typeof s.lat !== "number" || typeof s.lon !== "number") continue;
    if (Math.abs(s.lat - lat) < 0.02 && Math.abs(s.lon - lon) < 0.02) continue;
    Leaflet.circleMarker([s.lat, s.lon], {
      radius: 4,
      color: "#6e6e73",
      weight: 1.5,
      fillColor: "#ffffff",
      fillOpacity: 0.9,
    })
      .addTo(map)
      .bindTooltip(`${s.source}: ${[s.country_code, s.city].filter(Boolean).join(" · ")}`, { direction: "top", offset: [0, -4] });
  }

  const onTheme = (e) => applyTiles(e.detail?.theme || "light");
  window.addEventListener("netwof:theme", onTheme);

  // 确保容器布局稳定后刷新尺寸
  setTimeout(() => map.invalidateSize(), 60);

  return () => {
    window.removeEventListener("netwof:theme", onTheme);
    map.remove();
  };
}

/** 监控历史趋势 SVG 图（延迟折线 + 异常竖条） */
export function renderHistoryChartSvg(series) {
  const W = 760, H = 148, PAD_L = 42, PAD_R = 12, PAD_T = 14, PAD_B = 22;
  if (!series || !series.length) {
    return `<div class="chart-box"><div class="muted" style="padding:36px 0;text-align:center;">暂无历史采样数据</div></div>`;
  }
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const msValues = series.map((s) => s.avgMs).filter((v) => typeof v === "number");
  const maxMs = Math.max(20, ...msValues, 1);

  const xAt = (i) => PAD_L + (series.length === 1 ? plotW / 2 : (i / (series.length - 1)) * plotW);
  const yAt = (ms) => PAD_T + plotH - (Math.min(ms, maxMs) / maxMs) * plotH;

  let pathD = "";
  const failBars = [];
  series.forEach((p, i) => {
    const x = xAt(i);
    if (p.uptime < 100) {
      failBars.push(`<line x1="${x.toFixed(1)}" y1="${PAD_T}" x2="${x.toFixed(1)}" y2="${PAD_T + plotH}" stroke="var(--danger)" stroke-width="2" opacity="0.5"/>`);
    }
    if (typeof p.avgMs === "number") {
      const y = yAt(p.avgMs);
      pathD += (pathD ? " L " : "M ") + `${x.toFixed(1)} ${y.toFixed(1)}`;
    }
  });

  const gridLines = [0, 0.5, 1].map((r) => {
    const y = PAD_T + plotH * (1 - r);
    const val = Math.round(maxMs * r);
    return `<line x1="${PAD_L}" y1="${y.toFixed(1)}" x2="${W - PAD_R}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-width="0.75"/>
            <text x="${PAD_L - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-tertiary)" font-family="var(--font-mono)" font-size="10">${val}</text>`;
  });

  const firstTs = formatTime(series[0].ts).slice(5);
  const lastTs = formatTime(series[series.length - 1].ts).slice(5);

  return `<div class="chart-box">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="延迟趋势图">
      ${gridLines.join("")}
      ${failBars.join("")}
      ${pathD ? `<path d="${pathD}" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>` : ""}
      <text x="${PAD_L}" y="${H - 4}" fill="var(--text-tertiary)" font-family="var(--font-mono)" font-size="10">${esc(firstTs)}</text>
      <text x="${W - PAD_R}" y="${H - 4}" text-anchor="end" fill="var(--text-tertiary)" font-family="var(--font-mono)" font-size="10">${esc(lastTs)}（ms）</text>
    </svg>
  </div>`;
}

/** DawnUI 启发：字数环（Count Ring），用于留言输入框剩余字数反馈 */
export function bindCountRing(textarea, ringContainer, limit = 400) {
  const R = 9;
  const C = 2 * Math.PI * R;
  ringContainer.innerHTML = `
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="${R}" fill="none" stroke="var(--line-strong)" stroke-width="2"/>
      <circle class="cr-arc" cx="12" cy="12" r="${R}" fill="none" stroke="var(--accent)" stroke-width="2"
        stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}"
        stroke-linecap="round" transform="rotate(-90 12 12)"/>
    </svg>
    <span class="cr-text mono">0 / ${limit}</span>
  `;
  const arc = ringContainer.querySelector(".cr-arc");
  const txt = ringContainer.querySelector(".cr-text");
  const update = () => {
    const len = [...textarea.value].length;
    const ratio = Math.min(1, len / limit);
    arc.setAttribute("stroke-dashoffset", (C * (1 - ratio)).toFixed(1));
    const over = len > limit;
    const near = limit - len <= 40;
    arc.setAttribute("stroke", over ? "var(--danger)" : near ? "var(--warn)" : "var(--accent)");
    txt.textContent = over ? `超出 ${len - limit} 字` : `${len} / ${limit}`;
    txt.style.color = over ? "var(--danger)" : "var(--text-secondary)";
  };
  textarea.addEventListener("input", update);
  update();
  return update;
}
