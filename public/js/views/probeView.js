/** 多地 Ping / Traceroute / MTR / DNS / HTTP 与单点 TCP 延迟探测视图 */
import { apiJson, esc, toast } from "../api.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export function renderProbeView(root, state, initialTarget = "") {
  const defaultTarget = initialTarget || state.lastIpReport?.ip || "1.1.1.1";

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("多地探测与路由追踪", "Global Probe & Traceroute")}</h1>
        <p class="page-desc">${L("通过全球分布式节点执行 Ping、Traceroute、MTR、DNS 解析与 HTTP 探测，或直接发起 TCP 端口握手测速。", "Run distributed Ping, Traceroute, MTR, DNS, and HTTP measurements or instant TCP handshake checks.")}</p>
      </div>
    </div>

    <section class="section">
      <div class="section-head"><h2 class="section-title">${L("全球多节点探测", "Distributed Measurement")}</h2></div>
      <form class="form-grid" id="probe-form">
        <div class="field">
          <label for="probe-target">${L("目标 IP 或域名", "Target IP or Domain")}</label>
          <input class="input mono" id="probe-target" value="${esc(defaultTarget)}" placeholder="1.1.1.1 / example.com" />
        </div>
        <div class="field">
          <label for="probe-type">${L("探测类型", "Type")}</label>
          <select class="select" id="probe-type">
            <option value="ping">${L("Ping 延迟", "Ping Latency")}</option>
            <option value="traceroute">${L("Traceroute 路由追踪", "Traceroute")}</option>
            <option value="mtr">${L("MTR 综合链路", "MTR")}</option>
            <option value="dns">${L("DNS 全球解析", "DNS Lookup")}</option>
            <option value="http">${L("HTTPS 响应测试", "HTTPS Probe")}</option>
          </select>
        </div>
        <div class="field">
          <label for="probe-preset">${L("节点区域", "Region Preset")}</label>
          <select class="select" id="probe-preset">
            <option value="global">${L("全球均衡（港/日/新/台/美/德/英）", "Global Balanced")}</option>
            <option value="asia">${L("亚太优先（港/台/日/新/韩）", "Asia Pacific")}</option>
            <option value="cn_nearby">${L("中国及周边（中/港/台/日/新）", "Greater China & Nearby")}</option>
            <option value="us_eu">${L("欧美骨干（美/加/英/德/荷）", "US & Europe")}</option>
          </select>
        </div>
        <div class="field" style="display:flex;align-items:flex-end;">
          <button class="btn btn-primary" id="btn-probe-start" type="submit" style="width:100%;">${icon("activity", 14)}${L("开始探测", "Start Probe")}</button>
        </div>
      </form>
      <div id="probe-output" style="margin-top:16px;"></div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("快速 TCP 端口握手测试", "Quick TCP Handshake")}</h2>
        <span class="section-sub">${L("从当前服务端节点直接发起 TCP 三次握手，测量端口可达性与耗时", "Measure TCP connect reachability and handshake time")}</span>
      </div>
      <form class="toolbar-row" id="tcp-form">
        <input class="input mono" id="tcp-host" style="min-width:220px;" value="${esc(defaultTarget)}" placeholder="${L("主机或公网 IP", "Host or public IP")}" />
        <input class="input mono" id="tcp-port" type="number" min="1" max="65535" value="443" style="width:100px;" />
        <button class="btn" type="submit">${L("测试 TCP 端口", "Test TCP Port")}</button>
      </form>
      <div id="tcp-output"></div>
    </section>
  `;

  const out = root.querySelector("#probe-output");
  const tcpOut = root.querySelector("#tcp-output");
  let pollTimer = null;

  function renderResults(data) {
    const list = data.results || [];
    const finished = data.status === "finished";
    const statusLine = finished
      ? `<div class="muted" style="margin-bottom:12px;font-size:12.5px;">探测完成 · 共 ${list.length} 个节点 · 目标 <span class="mono">${esc(data.target)}</span></div>`
      : `<div class="loading-line" style="padding:0 0 12px;"><span class="spinner"></span>节点回传中（${list.filter((r) => r.result?.status === "finished").length}/${list.length}）…</div>`;

    if (data.type === "ping") {
      const avgs = list.map((r) => r.result?.stats?.avg).filter((v) => typeof v === "number");
      const maxMs = Math.max(100, ...avgs);
      out.innerHTML = `${statusLine}
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>节点地区</th><th>运营商 / ASN</th><th>解析 IP</th><th class="num-col">平均延迟</th><th style="width:140px;">柱状对比</th><th class="num-col">丢包率</th></tr></thead>
            <tbody>
              ${list.map((r) => {
                const st = r.result?.stats;
                const avg = st?.avg;
                const loss = st?.loss;
                const pct = typeof avg === "number" ? Math.min(100, Math.round((avg / maxMs) * 100)) : 0;
                const barCls = avg > 220 ? "danger" : avg > 120 ? "warn" : "accent";
                return `
                  <tr>
                    <td><span class="mono">${esc(r.probe.country)}</span> · ${esc(r.probe.city)}</td>
                    <td class="muted">${esc(r.probe.network)} <span class="mono">AS${r.probe.asn}</span></td>
                    <td class="mono muted">${esc(r.result?.resolvedAddress || "—")}</td>
                    <td class="num-col mono">${typeof avg === "number" ? `${avg.toFixed(1)} ms` : "—"}</td>
                    <td><div class="bar-track"><div class="bar-fill ${barCls}" style="width:${pct}%"></div></div></td>
                    <td class="num-col mono">${typeof loss === "number" ? (loss > 0 ? `<span style="color:var(--danger)">${loss}%</span>` : "0%") : "—"}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>`;
      return;
    }

    if (data.type === "traceroute" || data.type === "mtr") {
      out.innerHTML = `${statusLine}
        ${list.map((r) => {
          const hops = r.result?.hops || [];
          return `
            <div style="margin-bottom:20px;">
              <div style="font-weight:500;margin-bottom:8px;">
                <span class="mono">${esc(r.probe.country)}</span> · ${esc(r.probe.city)}
                <span class="muted" style="font-weight:400;">（${esc(r.probe.network)} · AS${r.probe.asn}）</span>
              </div>
              ${hops.length ? `
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th style="width:44px;">跳</th><th>节点 IP / 主机名</th><th>ASN</th><th class="num-col">延迟</th></tr></thead>
                  <tbody>
                    ${hops.map((h, i) => {
                      const rtt = h.stats?.avg ?? h.timings?.[0]?.rtt;
                      return `<tr>
                        <td class="mono muted">${i + 1}</td>
                        <td class="mono">${esc(h.resolvedAddress || "*")}${h.resolvedHostname && h.resolvedHostname !== h.resolvedAddress ? ` <span class="muted">${esc(h.resolvedHostname)}</span>` : ""}</td>
                        <td class="mono muted">${h.asn?.length ? `AS${h.asn[0]}` : "—"}</td>
                        <td class="num-col mono">${typeof rtt === "number" ? `${rtt.toFixed(1)} ms` : "*"}</td>
                      </tr>`;
                    }).join("")}
                  </tbody>
                </table>
              </div>` : `<div class="code-block">${esc(r.result?.rawOutput || "等待输出…")}</div>`}
            </div>
          `;
        }).join("")}`;
      return;
    }

    // DNS / HTTP
    out.innerHTML = `${statusLine}
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>节点地区</th><th>运营商</th><th>结果摘要</th></tr></thead>
          <tbody>
            ${list.map((r) => {
              const summary = data.type === "dns"
                ? (r.result?.answers || []).map((a) => `${a.type} ${a.value}`).join("; ") || r.result?.status || "—"
                : (r.result?.statusCode ? `HTTP ${r.result.statusCode} ${r.result.statusCodeName || ""}` : r.result?.status || "—");
              return `
                <tr>
                  <td><span class="mono">${esc(r.probe.country)}</span> · ${esc(r.probe.city)}</td>
                  <td class="muted">${esc(r.probe.network)}</td>
                  <td class="mono" style="font-size:12.5px;">${esc(summary)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>`;
  }

  root.querySelector("#probe-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (pollTimer) clearInterval(pollTimer);
    const target = root.querySelector("#probe-target").value.trim();
    const type = root.querySelector("#probe-type").value;
    const preset = root.querySelector("#probe-preset").value;
    if (!target) { toast("请输入目标地址"); return; }

    out.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在下发全球探测任务…</div>`;
    try {
      const created = await apiJson("/api/probe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, target, preset }),
      });

      let tries = 0;
      const poll = async () => {
        tries++;
        try {
          const res = await apiJson(`/api/probe/${encodeURIComponent(created.id)}`);
          renderResults(res.data);
          if (res.data.status === "finished" || tries >= 25) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        } catch (err) {
          clearInterval(pollTimer);
          pollTimer = null;
          out.innerHTML = `<div class="notice notice-danger"><span>${esc(err.message)}</span></div>`;
        }
      };
      await poll();
      pollTimer = setInterval(poll, 1200);
    } catch (err) {
      out.innerHTML = `<div class="notice notice-danger"><span>${esc(err.message)}</span></div>`;
    }
  });

  root.querySelector("#tcp-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const host = root.querySelector("#tcp-host").value.trim();
    const port = Number(root.querySelector("#tcp-port").value);
    tcpOut.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在握手 ${esc(host)}:${port}…</div>`;
    try {
      const res = await apiJson("/api/probe/tcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ host, port }),
      });
      const r = res.result;
      tcpOut.innerHTML = r.ok
        ? `<div class="kv-grid">
            <div class="kv-row"><span class="kv-k">连接状态</span><span class="kv-v">端口开放（握手成功）</span></div>
            <div class="kv-row"><span class="kv-k">TCP 握手耗时</span><span class="kv-v mono">${r.ms} ms</span></div>
            <div class="kv-row"><span class="kv-k">解析目标 IP</span><span class="kv-v mono">${esc(r.resolvedIp || host)}</span></div>
            <div class="kv-row"><span class="kv-k">探测出口节点</span><span class="kv-v mono">${esc(res.colo)}</span></div>
          </div>`
        : `<div class="notice notice-danger"><span>连接失败：${esc(r.error || "端口不可达")}</span></div>`;
    } catch (err) {
      tcpOut.innerHTML = `<div class="notice notice-danger"><span>${esc(err.message)}</span></div>`;
    }
  });

  return () => { if (pollTimer) clearInterval(pollTimer); };
}
