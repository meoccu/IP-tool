/** 主视图：IP 综合归属地、纯净度、风控值、原生属性、双栈入口与交互式定位地图 */
import {
  apiJson,
  copyText,
  downloadFile,
  esc,
  getDeviceHash,
  mountGeoMap,
  riskColorVar,
} from "../api.js";
import { L, trVal } from "../i18n.js";
import { icon } from "../icons.js";

function riskTagClass(score) {
  if (score <= 25) return "tag";
  if (score <= 55) return "tag tag-warn";
  return "tag tag-danger";
}

function scenarioTag(level) {
  const txt = trVal(level);
  if (level === "不建议") return `<span class="tag tag-danger">${esc(txt)}</span>`;
  if (level === "一般") return `<span class="tag tag-warn">${esc(txt)}</span>`;
  return `<span class="muted" style="font-size:12.5px;">${esc(txt)}</span>`;
}

function renderRiskRing(score) {
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(100, score)) / 100);
  const stroke = riskColorVar(score);
  return `<svg class="risk-ring" viewBox="0 0 58 58" aria-hidden="true">
    <circle class="track" cx="29" cy="29" r="${r}"/>
    <circle class="arc" cx="29" cy="29" r="${r}" stroke="${stroke}"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
      transform="rotate(-90 29 29)"/>
  </svg>`;
}

function countryFlagHtml(cc) {
  if (!cc || !/^[A-Za-z]{2}$/.test(cc)) return "";
  const code = cc.toLowerCase();
  return `<img class="subtitle-flag" src="https://flagcdn.com/${code}.svg" alt="${code.toUpperCase()}" width="18" height="13" loading="eager" onerror="this.remove()" />`;
}

function formatLocation(geo) {
  const parts = [geo.country || geo.country_code, geo.region, geo.city].filter(Boolean);
  const out = [];
  for (const p of parts) {
    const norm = p.toLowerCase().replace(/都$|省$|市$/, "");
    if (!out.some((x) => x.toLowerCase().replace(/都$|省$|市$/, "") === norm)) {
      out.push(p);
    }
  }
  return out.join(" · ") || L("未知位置", "Unknown location");
}

function buildTextSummary(d, locationText) {
  const lines = [
    `${L("IP 地址", "IP Address")}: ${d.ip} (IPv${d.version})`,
    `${L("归属地", "Location")}: ${locationText}${d.geo.timezone ? ` (${d.geo.timezone})` : ""}`,
    `${L("ASN / 组织", "ASN / Org")}: ${d.network.asn ? `AS${d.network.asn} ` : ""}${d.network.org || d.network.isp || "—"}`,
    `${L("BGP 前缀", "BGP Prefix")}: ${d.network.prefix || "—"}`,
    `${L("IP 类型", "Type")}: ${trVal(d.risk.usageType)} | ${trVal(d.risk.nativeLabel)} | ${trVal(d.risk.proxyType)}`,
    `${L("风控值", "Risk Score")}: ${d.risk.score}% (${trVal(d.risk.grade)})`,
    `DNSBL: ${d.risk.dnsblListedCount > 0 ? L(`命中 ${d.risk.dnsblListedCount} 项`, `${d.risk.dnsblListedCount} listed`) : L("未命中", "Clean")}`,
    `rDNS: ${d.network.ptr.join(", ") || L("无", "None")}`,
  ];
  return lines.join("\n");
}

export async function renderIpView(root, state, target = "", forceRefresh = false, isStale = () => false) {
  // 前端会话级 60s 缓存：切换标签或回看最近 IP 时 0ms 秒开（点击“刷新数据”时绕过）
  const cacheKey = target || "__me__";
  const cachedEntry = !forceRefresh && state.ipCache?.get(cacheKey);
  let res;

  if (cachedEntry && Date.now() - cachedEntry.ts < 60_000) {
    res = cachedEntry.res;
  } else {
    root.innerHTML = `<div class="loading-line"><span class="spinner"></span>${L(`正在查询 ${esc(target || "当前 IP")} 的多源数据…`, `Querying multi-source data for ${esc(target || "current IP")}…`)}</div>`;
    try {
      if (target) {
        res = await apiJson(`/api/ip/${encodeURIComponent(target)}${forceRefresh ? "?refresh=1" : ""}`);
      } else {
        const [dev, detectedIp] = await Promise.all([getDeviceHash(), state.initVisitor()]);
        res = await apiJson(`/api/me?device=${encodeURIComponent(dev)}`);
        if (res.localDev && detectedIp && detectedIp !== "127.0.0.1" && detectedIp !== "::1") {
          res = await apiJson(`/api/ip/${encodeURIComponent(detectedIp)}${forceRefresh ? "?refresh=1" : ""}`);
        } else if (res.visitorIp && !res.localDev) {
          state.visitorIp = res.visitorIp;
        }
      }
      if (state.ipCache) {
        state.ipCache.set(cacheKey, { ts: Date.now(), res });
        if (res.data?.ip) state.ipCache.set(res.data.ip, { ts: Date.now(), res });
      }
    } catch (e) {
      if (isStale()) return;
      root.innerHTML = `<div class="notice notice-danger"><span>${esc(e.message)}</span><button class="btn btn-sm" id="btn-retry-ip">${L("重试", "Retry")}</button></div>`;
      root.querySelector("#btn-retry-ip")?.addEventListener("click", () => renderIpView(root, state, target, true, isStale));
      return;
    }
  }

  if (isStale()) return;

  const d = res.data;
  state.lastIpReport = d;
  if (!target && !d.special) {
    state.visitorIp = d.ip;
    state.visitorReport = d;
  }
  state.addHistory(d.ip);
  state.updateSidebarIp();

  const locationText = formatLocation(d.geo);
  const asnLink = d.network.asn
    ? `<a href="#/bgp?q=AS${d.network.asn}" class="mono">AS${d.network.asn}</a>`
    : "—";
  const prefixLink = d.network.prefix
    ? `<a href="#/bgp?q=${encodeURIComponent(d.network.prefix)}" class="mono">${esc(d.network.prefix)}</a>`
    : "—";

  const resolvedNote = res.resolvedFrom
    ? `<div class="notice"><span>${L(
        `域名 <strong class="mono">${esc(res.resolvedFrom.host)}</strong> 解析至 <strong class="mono">${esc(d.ip)}</strong>`,
        `Domain <strong class="mono">${esc(res.resolvedFrom.host)}</strong> resolved to <strong class="mono">${esc(d.ip)}</strong>`,
      )}</span></div>`
    : "";

  const specialNote = d.special
    ? `<div class="notice notice-warn"><span>${L(`当前地址属于 ${esc(d.special)}，无公网归属地与风控记录。`, `Address belongs to ${esc(trVal(d.special))}; no public geo or risk records.`)}</span><button class="btn btn-sm" id="btn-sample-ip">${L("查看 8.8.8.8", "Inspect 8.8.8.8")}</button></div>`
    : "";

  const dualStackBar =
    !target && state.visitorV4 && state.visitorV6
      ? `<div class="notice">
          <span>${L("双栈网络", "Dual-Stack")} · IPv4 <a href="#/ip?q=${encodeURIComponent(state.visitorV4)}" class="mono">${esc(state.visitorV4)}</a> · IPv6 <a href="#/ip?q=${encodeURIComponent(state.visitorV6)}" class="mono">${esc(state.visitorV6)}</a></span>
        </div>`
      : "";

  const recentBar =
    state.history.length > 1
      ? `<div class="toolbar-row" style="margin:0 0 18px;">
          <span class="subtle" style="font-size:12px;">${L("最近查询", "Recent")}</span>
          ${state.history.map((h) => `<a href="#/ip?q=${encodeURIComponent(h)}" class="tag mono ${h === d.ip ? "tag-accent" : ""}">${esc(h)}</a>`).join("")}
        </div>`
      : "";

  const flagItems = [
    d.risk.flags.hosting && "机房 / IDC",
    d.risk.flags.proxy && "代理",
    d.risk.flags.vpn && "VPN",
    d.risk.flags.tor && "Tor 出口",
    d.risk.flags.crawler && "爬虫",
    d.risk.flags.abuser && "历史滥用",
    d.risk.flags.mobile && "移动网络",
    d.risk.flags.anycast && "Anycast 任播",
  ].filter(Boolean);

  const radarRow = d.network.radarBot
    ? `<span class="mono">${L("人类", "Human")} ${d.network.radarBot.human.toFixed(1)}% / ${L("机器", "Bot")} ${d.network.radarBot.bot.toFixed(1)}%</span>`
    : d.network.radarConfigured
      ? `<span class="muted">${L("该 ASN 暂无足够统计", "Insufficient ASN data")}</span>`
      : `<span class="muted">${L("暂未接入", "Not configured")}</span>`;

  root.innerHTML = `
    ${recentBar}
    ${dualStackBar}
    ${resolvedNote}
    ${specialNote}

    <header class="ip-hero">
      <div class="ip-hero-main">
        <div class="ip-address-row">
          <h1 class="ip-address">${esc(d.ip)}</h1>
          <span class="tag">IPv${d.version}</span>
          ${d.geo.country_code ? `<span class="tag mono">${esc(d.geo.country_code)}</span>` : ""}
          ${d.risk.score > 45 ? `<span class="${riskTagClass(d.risk.score)}">${esc(trVal(d.risk.grade))}</span>` : ""}
        </div>
        <p class="ip-subtitle">${countryFlagHtml(d.geo.country_code)}<span>${esc(locationText)}${d.network.org ? ` · ${esc(d.network.org)}` : ""}</span></p>
        <div class="toolbar-row" style="margin:12px 0 0;">
          <button class="btn btn-sm" id="btn-copy-ip" type="button">${icon("copy", 13)}${L("复制 IP", "Copy IP")}</button>
          <button class="btn btn-sm" id="btn-copy-summary" type="button">${icon("copy", 13)}${L("复制文本报告", "Copy Summary")}</button>
          <button class="btn btn-sm" id="btn-export-json" type="button">${icon("download", 13)}${L("导出 JSON", "Export JSON")}</button>
          <button class="btn btn-sm" id="btn-refresh-ip" type="button">${icon("refresh", 13)}${L("刷新数据", "Refresh")}</button>
          <a class="btn btn-sm" href="#/probe?target=${encodeURIComponent(d.ip)}">${icon("activity", 13)}${L("多地 Ping", "Global Ping")}</a>
          <a class="btn btn-sm" href="#/api?ip=${encodeURIComponent(d.ip)}">${icon("code", 13)}${L("生成卡片", "SVG Card")}</a>
        </div>
      </div>

      <div class="risk-gauge" title="${L("综合风控值（0 极度纯净 — 100 极度风险）", "Risk Score (0 Ultra Clean — 100 High Risk)")}">
        ${renderRiskRing(d.risk.score)}
        <div>
          <div class="risk-meta-score mono" style="color:${riskColorVar(d.risk.score)}">${d.risk.score}%</div>
          <div class="risk-meta-label">${L("风控值", "Risk")} · ${esc(trVal(d.risk.grade))}</div>
        </div>
      </div>
    </header>

    <div class="stat-strip">
      <div class="stat-cell">
        <div class="stat-label">${L("IP 类型", "IP Type")}</div>
        <div class="stat-val">${esc(trVal(d.risk.usageType))}</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">${L("广播属性", "Origin")}</div>
        <div class="stat-val">${esc(trVal(d.risk.nativeLabel))}${d.risk.rirCountry && d.risk.geoCountry ? ` <span class="muted mono" style="font-size:12px;font-weight:400;">(${esc(d.risk.rirCountry)}→${esc(d.risk.geoCountry)})</span>` : ""}</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">${L("代理属性", "Proxy")}</div>
        <div class="stat-val">${esc(trVal(d.risk.proxyType))}</div>
      </div>
      <div class="stat-cell">
        <div class="stat-label">${L("DNSBL 黑名单", "DNSBL")}</div>
        <div class="stat-val">${d.risk.dnsblListedCount > 0 ? `<span style="color:var(--danger)">${L(`命中 ${d.risk.dnsblListedCount} 项`, `${d.risk.dnsblListedCount} listed`)}</span>` : L("未命中", "Clean")}</div>
      </div>
    </div>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("基础与网络属性", "Network & Identity")}</h2>
        <span class="section-sub">${d.cached ? L("缓存数据", "Cached") : L("实时数据", "Live")}</span>
      </div>
      <div class="kv-grid">
        <div class="kv-row"><span class="kv-k">${L("地理位置", "Location")}</span><span class="kv-v">${esc(locationText)}</span></div>
        <div class="kv-row"><span class="kv-k">${L("ASN 自治系统", "ASN")}</span><span class="kv-v">${asnLink}${d.network.asName ? ` · ${esc(d.network.asName)}` : ""}</span></div>
        <div class="kv-row"><span class="kv-k">${L("归属组织 / ISP", "Organization / ISP")}</span><span class="kv-v">${esc(d.network.org || d.network.isp || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">${L("BGP 宣告前缀", "BGP Prefix")}</span><span class="kv-v">${prefixLink}</span></div>
        <div class="kv-row"><span class="kv-k">${L("RIR 注册机构 / 国家", "RIR / Country")}</span><span class="kv-v">${esc(d.network.rir || "—")}${d.network.rirCountry ? ` · <span class="mono">${esc(d.network.rirCountry)}</span>` : ""}</span></div>
        <div class="kv-row"><span class="kv-k">${L("时区", "Timezone")}</span><span class="kv-v mono">${esc(d.geo.timezone || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">${L("rDNS 反向解析", "Reverse DNS")}</span><span class="kv-v mono">${esc(d.network.ptr.join(", ") || L("无 PTR 记录", "No PTR"))}</span></div>
        <div class="kv-row"><span class="kv-k">${L("共享人数评估", "Shared Usage")}</span><span class="kv-v">${esc(trVal(d.risk.sharedUsers.label))}</span></div>
        <div class="kv-row"><span class="kv-k">${L("数字表示 / 邻居网段", "Numeric / Subnet")}</span><span class="kv-v mono">${d.ipNumber ? `${esc(d.ipNumber)} · ` : ""}${esc(d.neighborSubnet)}</span></div>
        <div class="kv-row"><span class="kv-k">${L("ASN 人机流量比", "ASN Human / Bot")}</span><span class="kv-v">${radarRow}</span></div>
        <div class="kv-row"><span class="kv-k">${L("风险特征标记", "Signals")}</span><span class="kv-v">${flagItems.length ? flagItems.map((f) => `<span class="tag tag-warn" style="margin-left:4px;">${esc(trVal(f))}</span>`).join("") : L("无异常标记", "None")}</span></div>
        <div class="kv-row"><span class="kv-k">${L("PeeringDB 互联规模", "PeeringDB")}</span><span class="kv-v">${d.network.peeringDb ? `${esc(d.network.peeringDb.info_type || "—")} · ${d.network.peeringDb.ix_count} IX / ${d.network.peeringDb.fac_count} ${L("机房", "Fac")}` : L("无公开记录", "No record")}</span></div>
      </div>
    </section>

    ${d.risk.scenarios.length ? `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("适用场景参考", "Use-Case Suitability")}</h2>
        <span class="section-sub">${L("基于 IP 类型、原生属性与风控分值综合评估", "Based on IP type, native origin, and risk score")}</span>
      </div>
      <div class="scenario-grid">
        ${d.risk.scenarios.map((s) => `
          <div class="scenario-cell">
            <div class="scenario-top">
              <span class="scenario-name">${esc(trVal(s.name))}</span>
              ${scenarioTag(s.level)}
            </div>
            <div class="scenario-reason">${esc(s.reason)}</div>
          </div>
        `).join("")}
      </div>
    </section>` : ""}

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("风控评分细则", "Risk Breakdown")}</h2>
        <span class="section-sub">${L(`共 ${d.risk.factors.length} 项加分因子，总计 ${d.risk.score}%`, `${d.risk.factors.length} factor(s), total ${d.risk.score}%`)}</span>
      </div>
      ${d.risk.factors.length ? `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>${L("因子", "Factor")}</th><th>${L("说明", "Detail")}</th><th class="num-col">${L("权重", "Weight")}</th></tr></thead>
          <tbody>
            ${d.risk.factors.map((f) => `
              <tr>
                <td>${esc(trVal(f.label))}</td>
                <td class="muted">${esc(f.detail)}</td>
                <td class="num-col mono" style="color:var(--warn)">+${f.delta}%</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>` : `<div class="muted">${L("未命中机房、广播、代理、黑名单或历史滥用加分项。", "No datacenter, broadcast, proxy, blocklist, or abuse factors triggered.")}</div>`}
    </section>

    ${d.geoSources.length ? `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("多源归属地对比与坐标", "Multi-Source Geolocation & Map")}</h2>
        <span class="section-sub">${L(`同时交叉核验 ${d.geoSources.length} 个独立数据库`, `Cross-checked across ${d.geoSources.length} sources`)}</span>
      </div>
      <div id="ip-geo-map" style="margin-bottom:16px;"></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${L("数据源", "Source")}</th>
              <th>${L("国家", "Country")}</th>
              <th>${L("地区 / 城市", "Region / City")}</th>
              <th>${L("时区", "Timezone")}</th>
              <th>${L("组织", "Organization")}</th>
              <th class="num-col">${L("耗时", "Time")}</th>
            </tr>
          </thead>
          <tbody>
            ${d.geoSources.map((s) => `
              <tr>
                <td>${esc(trVal(s.source))}</td>
                ${s.ok
                  ? `<td class="mono">${esc(s.country_code || "—")}${s.country ? ` ${esc(s.country)}` : ""}</td>
                     <td>${esc([s.region, s.city].filter(Boolean).join(" · ") || "—")}</td>
                     <td class="mono muted">${esc(s.timezone || "—")}</td>
                     <td class="muted">${esc(s.org || "—")}</td>
                     <td class="num-col mono muted">${s.ms} ms</td>`
                  : `<td colspan="4" class="muted">${L("获取失败：", "Failed: ")}${esc(s.error || L("超时", "Timeout"))}</td>
                     <td class="num-col mono muted">${s.ms} ms</td>`
                }
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>` : ""}

    ${d.dnsbl.length ? `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("DNSBL 实时黑名单检测", "DNSBL Blocklist Check")}</h2>
        <span class="section-sub">${L("针对 IPv4 地址查询主流反垃圾与滥用列表", "Real-time IPv4 blocklist lookup")}</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>${L("列表", "List")}</th><th>${L("查询区域", "Zone")}</th><th>${L("结果", "Result")}</th><th class="num-col">${L("返回码", "Code")}</th></tr></thead>
          <tbody>
            ${d.dnsbl.map((x) => `
              <tr>
                <td>${esc(x.list)}</td>
                <td class="mono muted">${esc(x.zone)}</td>
                <td>${x.listed ? `<span class="tag tag-danger">${L("已列入", "Listed")}</span>` : `<span class="muted">${L("未列入", "Clean")}</span>`}</td>
                <td class="num-col mono muted">${esc(x.code || "—")}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>` : ""}
  `;

  const mapHost = root.querySelector("#ip-geo-map");
  if (mapHost) {
    state.cleanup = mountGeoMap(mapHost, {
      lat: d.geo.lat,
      lon: d.geo.lon,
      label: locationText,
      geoSources: d.geoSources,
    });
  }

  root.querySelector("#btn-copy-ip")?.addEventListener("click", () => copyText(d.ip, L(`已复制 ${d.ip}`, `Copied ${d.ip}`)));
  root.querySelector("#btn-copy-summary")?.addEventListener("click", () => copyText(buildTextSummary(d, locationText), L("已复制文本报告", "Summary copied")));
  root.querySelector("#btn-export-json")?.addEventListener("click", () => {
    downloadFile(`ipv6dog-${d.ip}.json`, JSON.stringify(d, null, 2), "application/json");
  });
  root.querySelector("#btn-refresh-ip")?.addEventListener("click", () => {
    renderIpView(root, state, d.ip, true, isStale);
  });
  root.querySelector("#btn-sample-ip")?.addEventListener("click", () => {
    location.hash = "#/ip?q=8.8.8.8";
  });
}
