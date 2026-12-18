/** 批量 IP 摘要查询与批量 rDNS 反查（含 DawnUI 风格可排序表头与 CSV/JSON 导出） */
import { apiJson, downloadFile, esc, toast } from "../api.js";
import { L, trVal } from "../i18n.js";
import { icon } from "../icons.js";

const SAMPLE_IPS = `1.1.1.1\n8.8.8.8\n8.8.4.4\n208.67.222.222\n9.9.9.9`;

export function renderBatchView(root) {
  let mode = "geo"; // "geo" | "rdns"
  let rows = [];
  let sortKey = null;
  let sortDir = 1;

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("批量查询与反查", "Batch Lookup & rDNS")}</h1>
        <p class="page-desc">${L("每行输入一个 IPv4 或 IPv6（单次最多 50 条），支持批量归属地/类型分析与批量 rDNS 反向解析。", "Enter up to 50 IPv4/IPv6 addresses (one per line) for batch geolocation or reverse DNS lookup.")}</p>
      </div>
      <div class="segmented" id="batch-mode">
        <button type="button" class="active" data-mode="geo">${L("批量 IP 摘要", "Batch Summary")}</button>
        <button type="button" data-mode="rdns">${L("批量 rDNS 反查", "Batch rDNS")}</button>
      </div>
    </div>

    <section class="section">
      <textarea class="textarea mono" id="batch-input" placeholder="${L("每行一个 IP，或用逗号/空格分隔", "One IP per line, or separated by comma/space")}">${SAMPLE_IPS}</textarea>
      <div class="toolbar-row" style="margin-top:12px;">
        <button class="btn btn-primary" id="btn-batch-run" type="button">${icon("search", 14)}${L("开始查询", "Run Lookup")}</button>
        <button class="btn" id="btn-batch-csv" type="button" disabled>${icon("download", 14)}${L("导出 CSV", "Export CSV")}</button>
        <button class="btn" id="btn-batch-json" type="button" disabled>${icon("download", 14)}${L("导出 JSON", "Export JSON")}</button>
        <span class="muted" id="batch-count" style="margin-left:auto;font-size:12.5px;"></span>
      </div>
    </section>

    <section class="section" id="batch-output"></section>
  `;

  const ta = root.querySelector("#batch-input");
  const out = root.querySelector("#batch-output");
  const btnCsv = root.querySelector("#btn-batch-csv");
  const btnJson = root.querySelector("#btn-batch-json");
  const countEl = root.querySelector("#batch-count");

  function parseIps() {
    return [...new Set(ta.value.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))].slice(0, 50);
  }

  function renderTable() {
    if (!rows.length) {
      out.innerHTML = `<div class="muted">点击“开始查询”查看结果。点击表头可按列排序。</div>`;
      return;
    }

    const sorted = [...rows];
    if (sortKey) {
      sorted.sort((a, b) => {
        const av = a[sortKey] ?? "";
        const bv = b[sortKey] ?? "";
        return String(av).localeCompare(String(bv), "zh-CN", { numeric: true }) * sortDir;
      });
    }

    const th = (key, label) => {
      const active = sortKey === key;
      const arrow = active ? (sortDir > 0 ? " ↑" : " ↓") : "";
      return `<th class="sortable ${active ? "sort-active" : ""}" data-sort="${key}">${label}${arrow}</th>`;
    };

    if (mode === "geo") {
      out.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                ${th("ip", "IP 地址")}
                ${th("country_code", "国家")}
                ${th("city", "地区 / 城市")}
                ${th("asn", "ASN")}
                ${th("org", "组织 / 运营商")}
                ${th("usageType", "类型")}
                <th>rDNS</th>
              </tr>
            </thead>
            <tbody>
              ${sorted.map((r) => `
                <tr>
                  <td><a href="#/ip?q=${encodeURIComponent(r.ip)}" class="mono">${esc(r.ip)}</a></td>
                  ${r.ok
                    ? `<td class="mono">${esc(r.country_code || "—")}${r.country ? ` ${esc(r.country)}` : ""}</td>
                       <td>${esc([r.region, r.city].filter(Boolean).join(" · ") || "—")}</td>
                       <td class="mono">${r.asn ? `<a href="#/bgp?q=AS${r.asn}">AS${r.asn}</a>` : "—"}</td>
                       <td class="muted">${esc(r.org || r.isp || "—")}</td>
                       <td>${r.proxy ? `<span class="tag tag-danger">${esc(r.usageType)}</span>` : r.hosting ? `<span class="tag tag-warn">${esc(r.usageType)}</span>` : esc(r.usageType)}</td>
                       <td class="mono muted" style="font-size:12px;">${esc(r.reverse || "—")}</td>`
                    : `<td colspan="6"><span class="tag tag-danger">${esc(r.error || "查询失败")}</span></td>`
                  }
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else {
      out.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>${th("ip", "IP 地址")}<th>PTR 反向记录</th><th>状态</th></tr>
            </thead>
            <tbody>
              ${sorted.map((r) => `
                <tr>
                  <td><a href="#/ip?q=${encodeURIComponent(r.ip)}" class="mono">${esc(r.ip)}</a></td>
                  <td class="mono">${r.ptr?.length ? esc(r.ptr.join(", ")) : `<span class="muted">无 PTR 记录</span>`}</td>
                  <td>${r.ok ? `<span class="muted">正常</span>` : `<span class="tag tag-danger">${esc(r.error || "失败")}</span>`}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    out.querySelectorAll("th.sortable").forEach((el) => {
      el.addEventListener("click", () => {
        const k = el.dataset.sort;
        if (sortKey === k) {
          if (sortDir === 1) sortDir = -1;
          else { sortKey = null; sortDir = 1; }
        } else {
          sortKey = k;
          sortDir = 1;
        }
        renderTable();
      });
    });
  }

  root.querySelectorAll("#batch-mode button").forEach((btn) => {
    btn.addEventListener("click", () => {
      mode = btn.dataset.mode;
      root.querySelectorAll("#batch-mode button").forEach((b) => b.classList.toggle("active", b === btn));
      rows = [];
      sortKey = null;
      btnCsv.disabled = true;
      btnJson.disabled = true;
      renderTable();
    });
  });

  root.querySelector("#btn-batch-run").addEventListener("click", async () => {
    const ips = parseIps();
    if (!ips.length) { toast("请输入至少一个 IP"); return; }
    out.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在批量处理 ${ips.length} 条记录…</div>`;
    try {
      const ep = mode === "geo" ? "/api/ip/batch" : "/api/rdns/batch";
      const res = await apiJson(ep, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ips }),
      });
      rows = res.data || [];
      countEl.textContent = `共 ${rows.length} 条`;
      btnCsv.disabled = rows.length === 0;
      btnJson.disabled = rows.length === 0;
      renderTable();
    } catch (e) {
      out.innerHTML = `<div class="notice notice-danger"><span>${esc(e.message)}</span></div>`;
    }
  });

  btnJson.addEventListener("click", () => {
    downloadFile(`ipv6dog-${mode}.json`, JSON.stringify(rows, null, 2), "application/json");
  });

  btnCsv.addEventListener("click", () => {
    const headers = mode === "geo"
      ? ["ip", "country_code", "country", "region", "city", "asn", "org", "usageType", "reverse"]
      : ["ip", "ptr"];
    const lines = [headers.join(",")];
    for (const r of rows) {
      const vals = headers.map((h) => {
        const v = Array.isArray(r[h]) ? r[h].join(";") : (r[h] ?? "");
        return `"${String(v).replace(/"/g, '""')}"`;
      });
      lines.push(vals.join(","));
    }
    downloadFile(`ipv6dog-${mode}.csv`, "\uFEFF" + lines.join("\n"), "text/csv;charset=utf-8");
  });

  renderTable();
}
