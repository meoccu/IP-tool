/** 多站点出口分流检测（覆盖 Cloudflare / AI 服务 / 国内分流 / IPv4 & IPv6 独立出口） */
import { esc } from "../api.js";
import { runOutboundDetect } from "../clientProbes.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export function renderOutboundView(root, isStale = () => false) {
  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("多出口分流检测", "Outbound Split-Routing")}</h1>
        <p class="page-desc">${L("由当前浏览器直连国内外多个目标站点，对比各业务实际看到的出口 IP、边缘节点与响应延迟。", "Probes global and regional endpoints directly from your browser to detect split egress IPs and latency.")}</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" id="btn-outbound-run" type="button">${icon("refresh", 14)}${L("重新检测", "Re-run")}</button>
      </div>
    </div>

    <div id="outbound-summary"></div>
    <div id="outbound-table"></div>
  `;

  const sumEl = root.querySelector("#outbound-summary");
  const tblEl = root.querySelector("#outbound-table");

  async function run() {
    sumEl.innerHTML = "";
    tblEl.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在并发探测 14 个出口节点…</div>`;
    const rows = await runOutboundDetect();
    if (isStale()) return;
    const okRows = rows.filter((r) => r.ok && r.ip);
    const uniqueIps = [...new Set(okRows.map((r) => r.ip))];
    const uniqueCountries = [...new Set(okRows.map((r) => r.geo?.country_code).filter(Boolean))];
    const splitDetected = uniqueIps.length > 1;

    sumEl.innerHTML = `
      <div class="stat-strip" style="margin-bottom:24px;">
        <div class="stat-cell"><div class="stat-label">可达站点</div><div class="stat-val mono">${okRows.length} / ${rows.length}</div></div>
        <div class="stat-cell"><div class="stat-label">发现不同出口 IP</div><div class="stat-val mono">${uniqueIps.length}</div></div>
        <div class="stat-cell"><div class="stat-label">涉及国家 / 地区</div><div class="stat-val mono">${uniqueCountries.join(", ") || "—"}</div></div>
        <div class="stat-cell"><div class="stat-label">分流判定</div><div class="stat-val">${splitDetected ? `<span class="tag tag-warn">存在多出口分流</span>` : "单一出口"}</div></div>
      </div>
    `;

    tblEl.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>目标站点</th>
              <th>分组</th>
              <th>出口 IP</th>
              <th>归属地 / 运营商</th>
              <th>边缘节点</th>
              <th class="num-col">耗时</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const loc = r.geo
                ? [r.geo.country_code, r.geo.city || r.geo.country].filter(Boolean).join(" · ")
                : (r.loc || "—");
              const org = r.geo?.org || r.geo?.isp || "";
              return `
                <tr>
                  <td>${esc(r.name)}</td>
                  <td class="muted">${esc(r.category)}</td>
                  ${r.ok
                    ? `<td><a href="#/ip?q=${encodeURIComponent(r.ip)}" class="mono">${esc(r.ip)}</a></td>
                       <td>${esc(loc)}${org ? `<span class="muted"> · ${esc(org.slice(0, 28))}</span>` : ""}</td>
                       <td class="mono muted">${esc(r.colo || "—")}${r.warp && r.warp !== "off" ? ` · WARP ${esc(r.warp)}` : ""}</td>
                       <td class="num-col mono muted">${r.ms} ms</td>`
                    : `<td colspan="3"><span class="tag tag-danger">${esc(r.error || "连接失败")}</span></td>
                       <td class="num-col mono muted">${r.ms} ms</td>`
                  }
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  root.querySelector("#btn-outbound-run").addEventListener("click", run);
  run();
}
