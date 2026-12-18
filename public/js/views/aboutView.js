/** 关于页面：站点说明、作者信息、评分透明度与隐私原则（Apple Legal 质感） */
import { copyText } from "../api.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export function renderAboutView(root) {
  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("关于 IPv6.dog", "About IPv6.dog")}</h1>
        <p class="page-desc">${L("面向日常排查与网络分析的 IP 归属地、纯净度、BGP 拓扑、多地探测与隐私泄露诊断工具。", "IP geolocation, risk scoring, BGP topology, global probing, and privacy leak diagnostics.")}</p>
      </div>
    </div>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("作者信息", "Author")}</h2>
      </div>
      <div class="kv-grid">
        <div class="kv-row">
          <span class="kv-k">${L("作者", "Author")}</span>
          <span class="kv-v">砂糖橘猫</span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("个人博客", "Blog")}</span>
          <span class="kv-v mono"><a href="https://www.qwq.cool" target="_blank" rel="noopener noreferrer">www.qwq.cool</a></span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("联系邮箱", "Email")}</span>
          <span class="kv-v mono">
            <a href="mailto:info@limecn.com">info@limecn.com</a>
            <button class="btn btn-sm" id="btn-copy-email" type="button" style="margin-left:8px;">${icon("copy", 12)}${L("复制", "Copy")}</button>
          </span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("主站域名", "Website")}</span>
          <span class="kv-v mono"><a href="https://www.ipv6.dog" target="_blank" rel="noopener noreferrer">www.ipv6.dog</a></span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("开源仓库", "GitHub")}</span>
          <span class="kv-v mono"><a href="https://github.com/meoccu/IP-tool" target="_blank" rel="noopener noreferrer">github.com/meoccu/IP-tool</a></span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("开源协议", "License")}</span>
          <span class="kv-v">${L("保留所有权利（仅限源码查阅，除作者外禁止部署）", "All Rights Reserved (View-Only, No Deployment)")}</span>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("风控值与属性判定说明", "Methodology")}</h2>
      </div>
      <div class="kv-grid">
        <div class="kv-row">
          <span class="kv-k">${L("多源归属地比对", "Multi-Source Geo")}</span>
          <span class="kv-v muted">${L("交叉核验多家公开地理与路由库，独立展示各源结果与耗时，不隐藏差异", "Cross-checks multiple public geo and routing databases, showing every source transparently")}</span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("原生 / 广播判别", "Native vs Broadcast")}</span>
          <span class="kv-v muted">${L("比对 RIR 注册机构登记国家与实际地理定位国家是否一致", "Compares RIR registration country against observed geographic location")}</span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("风控评分机制", "Risk Scoring")}</span>
          <span class="kv-v muted">${L("0–100% 透明累加，每项加分因子与权重均在报告中逐条列明", "0–100% transparent additive scoring with itemized weights")}</span>
        </div>
        <div class="kv-row">
          <span class="kv-k">${L("共享人数参考", "Shared Usage")}</span>
          <span class="kv-v muted">${L("基于近 30 天匿名设备哈希去重计数，不保存明文个人身份信息", "30-day distinct anonymous device hash count; no personal identifiers stored")}</span>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("使用与隐私声明", "Privacy & Notice")}</h2>
      </div>
      <p class="muted" style="margin:0;max-width:720px;line-height:1.7;">
        ${L(
          "本站所展示的归属地、ASN、黑名单与风控分值均来源于实时公开网络数据与规则综合计算，仅作为网络排障与线路评估参考。浏览器指纹、WebRTC 与 DNS 泄露检测均在访问者本地会话内实时触发；网上邻居留言会对 IP 末段自动打码；服务器监控仅允许公网地址与常规业务端口。如发现数据偏差或有改进建议，欢迎通过上方邮箱联系作者。",
          "Geolocation, ASN, blocklist, and risk figures are derived from live public network databases for diagnostic reference. Browser fingerprint, WebRTC, and DNS leak checks run inside your local browser session. Neighbor board posts automatically mask the last IP segment, and server monitors only accept public targets. For corrections or feedback, contact the author via email above.",
        )}
      </p>
    </section>
  `;

  root.querySelector("#btn-copy-email")?.addEventListener("click", () => {
    copyText("info@limecn.com", L("已复制邮箱 info@limecn.com", "Copied info@limecn.com"));
  });
}
