/** WebRTC 泄露与 DNS 泄露综合检测视图 */
import { esc } from "../api.js";
import { runDnsLeakTest, runWebRtcLeakTest } from "../clientProbes.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export function renderLeakView(root, state, isStale = () => false) {
  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("隐私泄露检测", "Privacy Leak Tests")}</h1>
        <p class="page-desc">${L("通过多组国内外 STUN 服务器与随机域名 DNS 探针，检查真实公网 IP 与域名解析器是否绕过代理通道。", "Checks whether your real IP or DNS resolver leaks outside your tunnel via multi-STUN and random subdomain probes.")}</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" id="btn-leak-all" type="button">${icon("refresh", 14)}${L("重新全部检测", "Re-run All")}</button>
      </div>
    </div>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("WebRTC 泄露检测", "WebRTC Leak Test")}</h2>
        <button class="btn btn-sm" id="btn-webrtc-run" type="button">${L("单独重测", "Re-test")}</button>
      </div>
      <div id="webrtc-result"></div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("DNS 泄露检测", "DNS Leak Test")}</h2>
        <button class="btn btn-sm" id="btn-dns-run" type="button">${L("单独重测", "Re-test")}</button>
      </div>
      <div id="dns-result"></div>
    </section>
  `;

  const rtcEl = root.querySelector("#webrtc-result");
  const dnsEl = root.querySelector("#dns-result");

  async function runRtc() {
    rtcEl.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在连接 7 组 STUN 服务器收集 ICE 候选地址…</div>`;
    await state.initVisitor();
    const r = await runWebRtcLeakTest();
    if (isStale()) return;
    const exitIp = state.visitorIp;
    const leaked = exitIp ? r.allPublic.filter((ip) => ip !== exitIp) : [];

    const summaryNotice = leaked.length
      ? `<div class="notice notice-danger"><span>检测到 WebRTC 公网地址与主出口 IP（${esc(exitIp)}）不一致：${leaked.map((x) => `<strong class="mono">${esc(x)}</strong>`).join("、")}</span></div>`
      : r.allPublic.length
        ? `<div class="notice"><span>WebRTC 暴露的公网地址：${r.allPublic.map((x) => `<strong class="mono">${esc(x)}</strong>`).join("、")}${exitIp ? "（与当前主出口一致）" : ""}</span></div>`
        : `<div class="notice"><span>未检测到公网 IP 通过 WebRTC 暴露${r.allMdns.length ? `（已使用 mDNS 隐私保护）` : ""}。</span></div>`;

    rtcEl.innerHTML = `
      ${summaryNotice}
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>STUN 服务器</th><th>区域</th><th>公网候选 IP</th><th>归属地</th><th>内网 / mDNS</th></tr></thead>
          <tbody>
            ${r.rows.map((row) => {
              const pubHtml = row.publicIps.length
                ? row.publicIps.map((ip) => {
                    const diff = exitIp && ip !== exitIp;
                    return `<a href="#/ip?q=${encodeURIComponent(ip)}" class="mono">${esc(ip)}</a>${diff ? ` <span class="tag tag-danger">泄露</span>` : ""}`;
                  }).join("<br>")
                : `<span class="muted">无</span>`;
              const geoHtml = row.publicIps.length
                ? row.publicIps.map((ip) => {
                    const g = r.geoMap[ip];
                    return g ? esc([g.country_code, g.city || g.country, g.org].filter(Boolean).join(" · ")) : "—";
                  }).join("<br>")
                : "—";
              const localHtml = [...row.localIps, ...row.mdns].join(", ") || "—";
              return `
                <tr>
                  <td>${esc(row.name)}</td>
                  <td class="muted">${esc(row.region)}</td>
                  <td>${row.error ? `<span class="tag tag-warn">${esc(row.error)}</span>` : pubHtml}</td>
                  <td class="muted">${geoHtml}</td>
                  <td class="mono muted" style="font-size:12px;">${esc(localHtml)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  async function runDns() {
    dnsEl.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在通过随机子域探测实际生效的 DNS 出口…</div>`;
    const [list, visitorReport] = await Promise.all([runDnsLeakTest(), state.ensureVisitorReport()]);
    if (isStale()) return;
    const exitCountry = visitorReport?.geo?.country_code || state.lastIpReport?.geo?.country_code;
    const mismatch = exitCountry && list.some((x) => {
      const cc = x.geo?.country_code || x.hintCountry;
      return cc && cc.toUpperCase() !== exitCountry.toUpperCase();
    });

    if (!list.length) {
      dnsEl.innerHTML = `<div class="notice notice-warn"><span>未能获取到外部 DNS 探针响应，可能被浏览器拦截器或防火墙阻止。</span></div>`;
      return;
    }

    const banner = mismatch
      ? `<div class="notice notice-warn"><span>部分 DNS 解析器所在国家与当前主出口国家（<strong class="mono">${esc(exitCountry)}</strong>）不一致，请检查分流或 DNS 设置。</span></div>`
      : `<div class="notice"><span>共识别到 ${list.length} 个上游 DNS 解析器出口。</span></div>`;

    dnsEl.innerHTML = `
      ${banner}
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>DNS 解析器 IP</th><th>归属地</th><th>运营商 / 机构</th><th>命中探针</th></tr></thead>
          <tbody>
            ${list.map((x) => {
              const cc = x.geo?.country_code || x.hintCountry || "";
              const loc = x.geo
                ? [x.geo.country_code, x.geo.region, x.geo.city].filter(Boolean).join(" · ")
                : (x.hintCountry || "—");
              const org = x.geo?.org || x.geo?.isp || x.hintOrg || "—";
              const isDiff = exitCountry && cc && cc.toUpperCase() !== exitCountry.toUpperCase();
              return `
                <tr>
                  <td><a href="#/ip?q=${encodeURIComponent(x.ip)}" class="mono">${esc(x.ip)}</a>${isDiff ? ` <span class="tag tag-warn">跨区</span>` : ""}</td>
                  <td>${esc(loc)}</td>
                  <td class="muted">${esc(org)}</td>
                  <td class="muted" style="font-size:12px;">${esc(x.sources.join(" · "))}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  root.querySelector("#btn-webrtc-run").addEventListener("click", runRtc);
  root.querySelector("#btn-dns-run").addEventListener("click", runDns);
  root.querySelector("#btn-leak-all").addEventListener("click", () => { runRtc(); runDns(); });

  runRtc();
  runDns();
}
