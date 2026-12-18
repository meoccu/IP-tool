/** 综合环境检测、浏览器指纹采集、IP 交叉一致性校验与连接协议视角 */
import { apiJson, copyText, esc } from "../api.js";
import { collectFingerprint } from "../clientProbes.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export async function renderFingerprintView(root, state, isStale = () => false) {
  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("环境与浏览器指纹", "Environment & Fingerprint")}</h1>
        <p class="page-desc">${L("采集 Canvas、WebGL、Audio 与软硬件特征，并与当前出口 IP 进行时区、语言及平台交叉一致性核验。", "Collects Canvas, WebGL, Audio, and hardware signals, cross-checked against your exit IP timezone and locale.")}</p>
      </div>
      <div class="page-actions">
        <button class="btn" id="btn-copy-fp" type="button">${icon("copy", 14)}${L("复制指纹 ID", "Copy ID")}</button>
        <button class="btn btn-primary" id="btn-fp-refresh" type="button">${icon("refresh", 14)}${L("重新检测", "Re-run")}</button>
      </div>
    </div>
    <div id="fp-body"><div class="loading-line"><span class="spinner"></span>${L("正在采集设备指纹与连接参数…", "Collecting device fingerprint and connection metadata…")}</div></div>
  `;

  const body = root.querySelector("#fp-body");
  let lastFpId = "";

  async function run() {
    body.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在采集设备指纹与连接参数…</div>`;
    const visitorReport = await state.ensureVisitorReport();
    const [fp, cfRes] = await Promise.all([
      collectFingerprint(visitorReport || state.lastIpReport),
      apiJson("/api/env/cf").catch(() => null),
    ]);
    if (isStale()) return;
    lastFpId = fp.visitorId;
    const cf = cfRes?.data;
    const issues = fp.audits.filter((a) => !a.ok);

    body.innerHTML = `
      <div class="stat-strip" style="margin-bottom:24px;">
        <div class="stat-cell"><div class="stat-label">综合指纹 ID</div><div class="stat-val mono">${esc(fp.visitorId)}</div></div>
        <div class="stat-cell"><div class="stat-label">Canvas 哈希</div><div class="stat-val mono">${esc(fp.canvasHash)}</div></div>
        <div class="stat-cell"><div class="stat-label">Audio 哈希</div><div class="stat-val mono">${esc(fp.audioHash)}</div></div>
        <div class="stat-cell"><div class="stat-label">交叉一致性</div><div class="stat-val">${issues.length ? `<span style="color:var(--danger)">发现 ${issues.length} 项矛盾</span>` : "无矛盾"}</div></div>
      </div>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">环境交叉一致性核验</h2>
          <span class="section-sub">比对出口 IP 归属与本地浏览器环境声明</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>核验项</th><th>结论</th><th>详情</th></tr></thead>
            <tbody>
              ${fp.audits.map((a) => `
                <tr>
                  <td>${esc(a.item)}</td>
                  <td>${a.ok ? `<span class="muted">一致</span>` : `<span class="tag tag-danger">不一致</span>`}</td>
                  <td class="muted">${esc(a.detail)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2 class="section-title">浏览器与硬件特征</h2></div>
        <div class="kv-grid">
          <div class="kv-row"><span class="kv-k">系统时区</span><span class="kv-v mono">${esc(fp.timezone)} (${esc(fp.tzOffset)})</span></div>
          <div class="kv-row"><span class="kv-k">语言列表</span><span class="kv-v mono">${esc(fp.languages.join(", "))}</span></div>
          <div class="kv-row"><span class="kv-k">屏幕与缩放</span><span class="kv-v mono">${esc(fp.screen)}</span></div>
          <div class="kv-row"><span class="kv-k">硬件配置</span><span class="kv-v">${esc(fp.hardware)}</span></div>
          <div class="kv-row"><span class="kv-k">WebGL 厂商</span><span class="kv-v mono">${esc(fp.webgl.vendor)}</span></div>
          <div class="kv-row"><span class="kv-k">WebGL 渲染器</span><span class="kv-v mono">${esc(fp.webgl.renderer)}</span></div>
          <div class="kv-row"><span class="kv-k">平台 / 触控点</span><span class="kv-v mono">${esc(fp.platform)} · ${fp.touchPoints}</span></div>
          <div class="kv-row"><span class="kv-k">Cookie / DNT</span><span class="kv-v">${fp.cookiesEnabled ? "已启用" : "已禁用"} · DNT ${esc(fp.dnt)}</span></div>
          <div class="kv-row"><span class="kv-k">Client Hints</span><span class="kv-v mono">${esc(fp.uaData ? `${fp.uaData.platform} · ${fp.uaData.brands}` : "浏览器未提供")}</span></div>
          <div class="kv-row"><span class="kv-k">检测到常用字体</span><span class="kv-v muted">${esc(fp.fonts.join("、") || "无")}</span></div>
        </div>
        <div style="margin-top:14px;">
          <div class="kv-k" style="margin-bottom:6px;">User-Agent</div>
          <div class="code-block" style="white-space:pre-wrap;word-break:break-all;">${esc(fp.userAgent)}</div>
        </div>
      </section>

      ${cf ? `
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">服务端连接与协议视角</h2>
          <span class="section-sub">由接入边缘节点记录的握手参数</span>
        </div>
        <div class="kv-grid">
          <div class="kv-row"><span class="kv-k">接入 IP</span><span class="kv-v mono">${esc(cf.ip || "—")}</span></div>
          <div class="kv-row"><span class="kv-k">接入机房（Colo）</span><span class="kv-v mono">${esc(cf.colo || "—")}</span></div>
          <div class="kv-row"><span class="kv-k">HTTP 协议</span><span class="kv-v mono">${esc(cf.httpProtocol || "—")}</span></div>
          <div class="kv-row"><span class="kv-k">TLS 版本与套件</span><span class="kv-v mono">${esc([cf.tlsVersion, cf.tlsCipher].filter(Boolean).join(" · ") || "—")}</span></div>
          <div class="kv-row"><span class="kv-k">客户端 TCP RTT</span><span class="kv-v mono">${cf.clientTcpRtt ? `${cf.clientTcpRtt} ms` : "—"}</span></div>
          <div class="kv-row"><span class="kv-k">边缘识别 ASN</span><span class="kv-v mono">${cf.asn ? `AS${cf.asn} ${esc(cf.asOrganization || "")}` : "—"}</span></div>
        </div>
      </section>` : ""}
    `;
  }

  root.querySelector("#btn-copy-fp").addEventListener("click", () => {
    if (lastFpId) copyText(lastFpId, `已复制指纹 ID：${lastFpId}`);
  });
  root.querySelector("#btn-fp-refresh").addEventListener("click", run);
  run();
}
