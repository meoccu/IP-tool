/** ASN 与 IP 前缀 / BGP 拓扑视图（内置 IPv4 CIDR 子网计算器） */
import { apiJson, esc } from "../api.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

function calcIpv4Cidr(input) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(input.trim());
  if (!m) return null;
  const octs = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octs.some((o) => o > 255)) return null;
  const prefix = m[5] === undefined ? 24 : Number(m[5]);
  if (prefix < 0 || prefix > 32) return null;

  const ipInt = ((octs[0] << 24) >>> 0) + (octs[1] << 16) + (octs[2] << 8) + octs[3];
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const wildcard = (~mask) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const broadcast = (network | wildcard) >>> 0;
  const total = Math.pow(2, 32 - prefix);
  const usable = prefix >= 31 ? total : Math.max(0, total - 2);
  const fmt = (n) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
  const firstUsable = prefix >= 31 ? fmt(network) : fmt((network + 1) >>> 0);
  const lastUsable = prefix >= 31 ? fmt(broadcast) : fmt((broadcast - 1) >>> 0);
  return {
    cidr: `${fmt(network)}/${prefix}`,
    mask: fmt(mask),
    wildcard: fmt(wildcard),
    network: fmt(network),
    broadcast: fmt(broadcast),
    range: `${firstUsable} — ${lastUsable}`,
    total: total.toLocaleString("en-US"),
    usable: usable.toLocaleString("en-US"),
  };
}

export async function renderBgpView(root, state, initialQuery = "", isStale = () => false) {
  const qVal = initialQuery || (state.lastIpReport?.network?.asn ? `AS${state.lastIpReport.network.asn}` : "AS16509");

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("ASN 与 BGP 拓扑", "ASN & BGP Topology")}</h1>
        <p class="page-desc">${L("查询自治系统号（如 AS16509）或 IP 前缀（如 35.72.0.0/13）的宣告网段、BGP 邻居、路由历史、WHOIS 与子网划分。", "Inspect announced prefixes, BGP neighbors, routing history, WHOIS, and IPv4 CIDR subnets.")}</p>
      </div>
    </div>

    <form class="toolbar-row" id="bgp-form">
      <input class="input mono" id="bgp-input" style="min-width:260px;" value="${esc(qVal)}" placeholder="${L("AS16509 或 35.72.0.0/13", "AS16509 or 35.72.0.0/13")}" />
      <button class="btn btn-primary" type="submit">${icon("search", 14)}${L("查询拓扑", "Lookup")}</button>
      <button class="btn btn-ghost btn-sm" type="button" data-quick="AS16509">AS16509</button>
      <button class="btn btn-ghost btn-sm" type="button" data-quick="AS13335">AS13335</button>
      <button class="btn btn-ghost btn-sm" type="button" data-quick="35.72.0.0/13">35.72.0.0/13</button>
    </form>

    <div id="bgp-result"></div>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("CIDR 子网计算器", "CIDR Subnet Calculator")}</h2>
        <span class="section-sub">${L("输入 IPv4/前缀长度即时计算掩码、可用范围与主机数", "Instant IPv4 mask, range, and host count")}</span>
      </div>
      <div class="toolbar-row">
        <input class="input mono" id="cidr-calc-input" style="width:240px;" value="35.72.0.0/13" placeholder="192.168.1.0/24" />
      </div>
      <div id="cidr-calc-out"></div>
    </section>
  `;

  const input = root.querySelector("#bgp-input");
  const out = root.querySelector("#bgp-result");
  const cidrInput = root.querySelector("#cidr-calc-input");
  const cidrOut = root.querySelector("#cidr-calc-out");

  function updateCidrCalc() {
    const res = calcIpv4Cidr(cidrInput.value);
    if (!res) {
      cidrOut.innerHTML = `<div class="muted">请输入有效的 IPv4 CIDR（如 35.72.0.0/13 或 10.0.0.1/24）。</div>`;
      return;
    }
    cidrOut.innerHTML = `
      <div class="kv-grid">
        <div class="kv-row"><span class="kv-k">标准网段</span><span class="kv-v mono">${esc(res.cidr)}</span></div>
        <div class="kv-row"><span class="kv-k">子网掩码 / 反掩码</span><span class="kv-v mono">${esc(res.mask)} · ${esc(res.wildcard)}</span></div>
        <div class="kv-row"><span class="kv-k">网络地址 / 广播地址</span><span class="kv-v mono">${esc(res.network)} · ${esc(res.broadcast)}</span></div>
        <div class="kv-row"><span class="kv-k">可用地址范围</span><span class="kv-v mono">${esc(res.range)}</span></div>
        <div class="kv-row"><span class="kv-k">总地址数</span><span class="kv-v mono">${esc(res.total)}</span></div>
        <div class="kv-row"><span class="kv-k">可用主机数</span><span class="kv-v mono">${esc(res.usable)}</span></div>
      </div>
    `;
  }
  cidrInput.addEventListener("input", updateCidrCalc);
  updateCidrCalc();

  let reqSeq = 0;
  async function run(query) {
    const q = query.trim();
    if (!q) return;
    if (calcIpv4Cidr(q)) {
      cidrInput.value = q;
      updateCidrCalc();
    }
    const myReq = ++reqSeq;
    out.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在查询 ${esc(q)}…</div>`;
    const isAsn = /^(?:as)?\d+$/i.test(q);
    try {
      if (isAsn) {
        const res = await apiJson(`/api/asn/${encodeURIComponent(q)}`);
        if (isStale() || myReq !== reqSeq) return;
        renderAsnDetail(out, res.data);
      } else {
        const res = await apiJson(`/api/prefix?q=${encodeURIComponent(q)}`);
        if (isStale() || myReq !== reqSeq) return;
        renderPrefixDetail(out, res.data);
      }
    } catch (e) {
      if (isStale() || myReq !== reqSeq) return;
      out.innerHTML = `<div class="notice notice-danger"><span>${esc(e.message)}</span></div>`;
    }
  }

  root.querySelector("#bgp-form").addEventListener("submit", (e) => {
    e.preventDefault();
    run(input.value);
  });
  root.querySelectorAll("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      input.value = btn.dataset.quick;
      run(input.value);
    });
  });

  run(qVal);
}

function renderAsnDetail(out, d) {
  const ov = d.overview;
  const pdb = d.peeringDb;
  const pref = d.prefixes;
  const neigh = d.neighbours;

  out.innerHTML = `
    <div class="stat-strip">
      <div class="stat-cell"><div class="stat-label">自治系统</div><div class="stat-val mono">AS${d.asn}</div></div>
      <div class="stat-cell"><div class="stat-label">IPv4 / IPv6 前缀</div><div class="stat-val mono">${pref ? `${pref.v4Count} / ${pref.v6Count}` : "—"}</div></div>
      <div class="stat-cell"><div class="stat-label">上游 / 下游邻居</div><div class="stat-val mono">${neigh ? `${neigh.leftCount} / ${neigh.rightCount}` : "—"}</div></div>
      <div class="stat-cell"><div class="stat-label">PeeringDB 节点</div><div class="stat-val mono">${pdb ? `${pdb.ix_count} IX · ${pdb.fac_count} 机房` : "—"}</div></div>
    </div>

    <section class="section">
      <div class="section-head"><h2 class="section-title">机构与网络档案</h2></div>
      <div class="kv-grid">
        <div class="kv-row"><span class="kv-k">持有机构</span><span class="kv-v">${esc(ov?.holder || pdb?.name || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">分配机构</span><span class="kv-v">${esc(ov?.block?.desc || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">网络类型</span><span class="kv-v">${esc(pdb?.info_type || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">覆盖范围 / 流量比</span><span class="kv-v">${esc([pdb?.info_scope, pdb?.info_ratio].filter(Boolean).join(" · ") || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">IRR AS-SET</span><span class="kv-v mono">${esc(pdb?.irr_as_set || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">ASN 人机流量比</span><span class="kv-v">${d.radarBot ? `<span class="mono">人类 ${d.radarBot.human.toFixed(1)}% / 机器 ${d.radarBot.bot.toFixed(1)}%</span>` : (d.radarConfigured ? "统计不足" : "暂未接入")}</span></div>
      </div>
    </section>

    ${neigh?.neighbours?.length ? `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">主要 BGP 邻居</h2>
        <span class="section-sub">展示权重前 ${neigh.neighbours.length} 个相邻 ASN</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>相邻 ASN</th><th>方向</th><th class="num-col">可见度权重</th></tr></thead>
          <tbody>
            ${neigh.neighbours.slice(0, 30).map((n) => `
              <tr>
                <td><a href="#/bgp?q=AS${n.asn}" class="mono">AS${n.asn}</a></td>
                <td class="muted">${n.type === "left" ? "上游（Upstream）" : n.type === "right" ? "下游（Downstream）" : "对等 / 未定"}</td>
                <td class="num-col mono muted">${n.power}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>` : ""}

    ${pref?.prefixes?.length ? `
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">当前宣告前缀</h2>
        <span class="section-sub">展示前 ${pref.prefixes.length} 条</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${pref.prefixes.map((p) => `<a href="#/bgp?q=${encodeURIComponent(p)}" class="tag mono">${esc(p)}</a>`).join("")}
      </div>
    </section>` : ""}

    ${d.whois?.records?.length ? `
    <section class="section">
      <div class="section-head"><h2 class="section-title">WHOIS 注册记录</h2></div>
      <div class="kv-grid">
        ${d.whois.records.slice(0, 20).map((r) => `<div class="kv-row"><span class="kv-k mono">${esc(r.key)}</span><span class="kv-v mono">${esc(r.value)}</span></div>`).join("")}
      </div>
    </section>` : ""}
  `;
}

function renderPrefixDetail(out, d) {
  const ov = d.overview;
  out.innerHTML = `
    <section class="section">
      <div class="section-head"><h2 class="section-title">前缀概览</h2></div>
      <div class="kv-grid">
        <div class="kv-row"><span class="kv-k">查询目标</span><span class="kv-v mono">${esc(d.resource)}</span></div>
        <div class="kv-row"><span class="kv-k">BGP 聚合前缀</span><span class="kv-v mono">${esc(ov?.prefix || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">宣告状态</span><span class="kv-v">${ov?.announced ? "已宣告" : `<span class="tag tag-warn">未宣告</span>`}</span></div>
        <div class="kv-row"><span class="kv-k">RIR 注册国</span><span class="kv-v mono">${esc(d.rirCountry?.country || "—")}</span></div>
        <div class="kv-row"><span class="kv-k">所属 ASN</span><span class="kv-v">${ov?.asns?.length ? ov.asns.map((a) => `<a href="#/bgp?q=AS${a.asn}" class="mono">AS${a.asn}</a> ${esc(a.holder)}`).join("<br>") : "—"}</span></div>
        <div class="kv-row"><span class="kv-k">地址块归属</span><span class="kv-v">${esc(ov?.block?.desc || "—")}</span></div>
      </div>
    </section>

    ${d.history?.length ? `
    <section class="section">
      <div class="section-head"><h2 class="section-title">ASN 路由历史变更</h2></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>源 ASN</th><th>前缀</th><th>首次可见</th><th>最近可见</th></tr></thead>
          <tbody>
            ${d.history.map((h) => `
              <tr>
                <td><a href="#/bgp?q=AS${h.origin}" class="mono">AS${h.origin}</a></td>
                <td class="mono">${esc(h.prefix)}</td>
                <td class="mono muted">${esc(h.firstSeen.slice(0, 10))}</td>
                <td class="mono muted">${esc(h.lastSeen.slice(0, 10))}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>` : ""}

    ${d.whois?.records?.length ? `
    <section class="section">
      <div class="section-head"><h2 class="section-title">WHOIS 记录</h2></div>
      <div class="kv-grid">
        ${d.whois.records.slice(0, 20).map((r) => `<div class="kv-row"><span class="kv-k mono">${esc(r.key)}</span><span class="kv-v mono">${esc(r.value)}</span></div>`).join("")}
      </div>
    </section>` : ""}
  `;
}
