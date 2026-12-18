/** 快捷数据接口与动态 SVG 信息卡片定制视图 */
import { copyText, esc } from "../api.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export function renderApiView(root, state, initialIp = "") {
  const origin = location.origin;
  const sampleIp = initialIp || state.lastIpReport?.ip || "8.8.8.8";
  let cardTheme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("数据接口与签名卡片", "API & SVG Card")}</h1>
        <p class="page-desc">${L("提供免鉴权的纯文本、JSON 查询端点，以及可直接嵌入博客或论坛的实时 SVG 信息卡片。", "Plaintext and JSON query endpoints plus live embeddable SVG info cards.")}</p>
      </div>
    </div>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("实时 SVG 信息卡片", "Live SVG Info Card")}</h2>
        <div class="segmented" id="card-theme">
          <button type="button" class="${cardTheme === "light" ? "active" : ""}" data-theme="light">${L("浅色", "Light")}</button>
          <button type="button" class="${cardTheme === "dark" ? "active" : ""}" data-theme="dark">${L("深色", "Dark")}</button>
        </div>
      </div>
      <div class="toolbar-row">
        <input class="input mono" id="card-ip-input" style="width:220px;" value="${esc(sampleIp)}" placeholder="${L("留空则显示访问者自身 IP", "Leave blank for visitor IP")}" />
        <button class="btn" id="btn-card-preview" type="button">${L("更新预览", "Preview")}</button>
        <button class="btn" id="btn-copy-md" type="button">${icon("copy", 13)}${L("复制 Markdown", "Copy Markdown")}</button>
        <button class="btn" id="btn-copy-html" type="button">${icon("copy", 13)}${L("复制 HTML", "Copy HTML")}</button>
      </div>
      <div id="card-preview" style="margin:14px 0;"></div>
      <div class="code-block" id="card-code"></div>
    </section>

    <section class="section">
      <div class="section-head"><h2 class="section-title">${L("常用命令行与程序接口", "Endpoints")}</h2></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>${L("接口路径", "Endpoint")}</th><th>${L("格式", "Format")}</th><th>${L("用途说明", "Description")}</th><th class="num-col">${L("示例", "Example")}</th></tr></thead>
          <tbody>
            <tr>
              <td class="mono">GET /ip</td>
              <td class="muted">text/plain</td>
              <td>${L("直接返回调用者公网 IP", "Returns caller public IP")}</td>
              <td class="num-col"><button class="btn btn-sm" data-curl="curl -s ${esc(origin)}/ip">${L("复制 curl", "Copy curl")}</button></td>
            </tr>
            <tr>
              <td class="mono">GET /geo?ip=…</td>
              <td class="muted">text/plain</td>
              <td>${L("4 行纯文本：IP、归属地、ASN、类型与风控值", "4-line summary: IP, location, ASN, type & risk")}</td>
              <td class="num-col"><button class="btn btn-sm" data-curl="curl -s '${esc(origin)}/geo?ip=${esc(sampleIp)}'">${L("复制 curl", "Copy curl")}</button></td>
            </tr>
            <tr>
              <td class="mono">GET /json?ip=…</td>
              <td class="muted">application/json</td>
              <td>${L("完整多源归属地、风控细则、DNSBL 与场景评估", "Full multi-source geo, risk breakdown, DNSBL & scenarios")}</td>
              <td class="num-col"><button class="btn btn-sm" data-curl="curl -s '${esc(origin)}/json?ip=${esc(sampleIp)}'">${L("复制 curl", "Copy curl")}</button></td>
            </tr>
            <tr>
              <td class="mono">GET /api/ip/:target</td>
              <td class="muted">application/json</td>
              <td>${L("支持 IPv4、IPv6 或域名自动解析", "IPv4, IPv6, or domain auto-resolution")}</td>
              <td class="num-col"><button class="btn btn-sm" data-curl="curl -s '${esc(origin)}/api/ip/${esc(sampleIp)}'">${L("复制 curl", "Copy curl")}</button></td>
            </tr>
            <tr>
              <td class="mono">POST /api/ip/batch</td>
              <td class="muted">application/json</td>
              <td>${L("批量查询最多 50 个 IP 摘要", "Batch lookup up to 50 IPs")}</td>
              <td class="num-col"><button class="btn btn-sm" data-curl="curl -s -X POST '${esc(origin)}/api/ip/batch' -H 'Content-Type: application/json' -d '{\"ips\":[\"1.1.1.1\",\"8.8.8.8\"]}'">${L("复制 curl", "Copy curl")}</button></td>
            </tr>
            <tr>
              <td class="mono">GET /api/asn/:asn</td>
              <td class="muted">application/json</td>
              <td>${L("ASN 概览、宣告前缀、BGP 邻居、PeeringDB 与 WHOIS", "ASN overview, prefixes, BGP neighbors, PeeringDB & WHOIS")}</td>
              <td class="num-col"><button class="btn btn-sm" data-curl="curl -s '${esc(origin)}/api/asn/16509'">${L("复制 curl", "Copy curl")}</button></td>
            </tr>
            <tr>
              <td class="mono">GET /api/prefix?q=…</td>
              <td class="muted">application/json</td>
              <td>${L("IP 前缀 BGP 路由历史与 RIR 注册国", "BGP routing history & RIR country")}</td>
              <td class="num-col"><button class="btn btn-sm" data-curl="curl -s '${esc(origin)}/api/prefix?q=35.72.0.0/13'">${L("复制 curl", "Copy curl")}</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  `;

  const ipInput = root.querySelector("#card-ip-input");
  const preview = root.querySelector("#card-preview");
  const codeBox = root.querySelector("#card-code");

  function cardUrl() {
    const ip = ipInput.value.trim();
    const params = new URLSearchParams();
    if (ip) params.set("ip", ip);
    if (cardTheme === "dark") params.set("theme", "dark");
    const qs = params.toString();
    return `${origin}/card.svg${qs ? `?${qs}` : ""}`;
  }

  function updateCard() {
    const url = cardUrl();
    preview.innerHTML = `<img src="${esc(url)}" alt="IP 信息卡片预览" style="max-width:100%;height:auto;display:block;" />`;
    codeBox.textContent = `Markdown: ![IP Info](${url})\nHTML:     <img src="${url}" alt="IP Info" />`;
  }

  root.querySelectorAll("#card-theme button").forEach((btn) => {
    btn.addEventListener("click", () => {
      cardTheme = btn.dataset.theme;
      root.querySelectorAll("#card-theme button").forEach((b) => b.classList.toggle("active", b === btn));
      updateCard();
    });
  });
  root.querySelector("#btn-card-preview").addEventListener("click", updateCard);
  root.querySelector("#btn-copy-md").addEventListener("click", () => copyText(`![IP Info](${cardUrl()})`, "已复制 Markdown"));
  root.querySelector("#btn-copy-html").addEventListener("click", () => copyText(`<img src="${cardUrl()}" alt="IP Info" />`, "已复制 HTML"));
  root.querySelectorAll("[data-curl]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.dataset.curl, "已复制命令"));
  });

  updateCard();
}
