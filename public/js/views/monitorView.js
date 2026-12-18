/** 全球节点可用性与延迟监控视图（支持 24 小时 / 5 天 / 30 天 / 1 年趋势） */
import {
  apiJson,
  copyText,
  esc,
  formatTime,
  getOwnerToken,
  renderHistoryChartSvg,
  setOwnerToken,
  toast,
} from "../api.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export function renderMonitorView(root, isStale = () => false) {
  let activeId = null;
  let activeRange = "24h";
  let filterMine = false;
  let monitors = [];

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("服务器监控", "Server Monitors")}</h1>
        <p class="page-desc">${L("每 5 分钟自动执行 TCP 握手可用性与延迟采样，记录 24 小时至 1 年历史曲线。", "Automated 5-minute TCP uptime and latency sampling with 24h to 1y history charts.")}</p>
      </div>
      <div class="page-actions">
        <div class="segmented" id="mon-filter">
          <button type="button" class="active" data-mine="0">${L("全部可见", "All Visible")}</button>
          <button type="button" data-mine="1">${L("仅我创建的", "Mine Only")}</button>
        </div>
        <button class="btn btn-primary" id="btn-toggle-create" type="button">${icon("plus", 14)}${L("新建监控", "New Monitor")}</button>
      </div>
    </div>

    <section class="section" id="mon-create-panel" style="display:none;">
      <div class="section-head">
        <h2 class="section-title">新建 TCP 监控项</h2>
        <span class="section-sub">管理令牌保存在本地浏览器，用于后续删除或管理私有节点</span>
      </div>
      <form id="mon-create-form">
        <div class="form-grid">
          <div class="field">
            <label for="mon-name">节点名称</label>
            <input class="input" id="mon-name" required maxlength="48" placeholder="例如 东京节点 A" />
          </div>
          <div class="field">
            <label for="mon-host">公网 IP 或域名</label>
            <input class="input mono" id="mon-host" required placeholder="例如 1.1.1.1 或 example.com" />
          </div>
          <div class="field">
            <label for="mon-port">TCP 端口</label>
            <input class="input mono" id="mon-port" type="number" min="1" max="65535" value="443" required />
          </div>
          <div class="field">
            <label for="mon-public">可见范围</label>
            <select class="select" id="mon-public">
              <option value="1">公开展示</option>
              <option value="0">仅凭当前令牌可见</option>
            </select>
          </div>
        </div>
        <div class="toolbar-row" style="margin-bottom:0;">
          <button class="btn btn-primary" type="submit">保存并立即检测</button>
          <button class="btn" type="button" id="btn-cancel-create">取消</button>
        </div>
      </form>
    </section>

    <section class="section" id="mon-list-wrap"></section>
    <section class="section" id="mon-detail-wrap" style="display:none;"></section>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">管理令牌</h2>
        <span class="section-sub">更换设备时填入同一令牌即可找回你创建的监控项</span>
      </div>
      <div class="toolbar-row" style="margin-bottom:0;">
        <input class="input mono" id="mon-token-input" style="min-width:280px;" value="${esc(getOwnerToken())}" />
        <button class="btn" id="btn-copy-token" type="button">${icon("copy", 14)}复制令牌</button>
        <button class="btn" id="btn-save-token" type="button">切换令牌</button>
      </div>
    </section>
  `;

  const createPanel = root.querySelector("#mon-create-panel");
  const listWrap = root.querySelector("#mon-list-wrap");
  const detailWrap = root.querySelector("#mon-detail-wrap");

  function authHeaders() {
    return { "x-owner-token": getOwnerToken() };
  }

  async function loadList() {
    listWrap.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在加载监控列表…</div>`;
    try {
      const res = await apiJson(`/api/monitors${filterMine ? "?mine=1" : ""}`, { headers: authHeaders() });
      monitors = res.data || [];
      renderList();
      if (activeId && monitors.some((m) => m.id === activeId)) {
        loadDetail(activeId);
      } else if (monitors.length && !activeId) {
        loadDetail(monitors[0].id);
      } else if (!monitors.length) {
        detailWrap.style.display = "none";
      }
    } catch (e) {
      listWrap.innerHTML = `<div class="notice notice-danger"><span>${esc(e.message)}</span></div>`;
    }
  }

  function renderList() {
    if (!monitors.length) {
      listWrap.innerHTML = `<div class="muted">暂无监控节点，点击右上角“新建监控”添加第一台服务器。</div>`;
      return;
    }
    listWrap.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>名称</th>
              <th>目标地址</th>
              <th>最新状态</th>
              <th class="num-col">最近延迟</th>
              <th>最近采样</th>
              <th class="num-col">操作</th>
            </tr>
          </thead>
          <tbody>
            ${monitors.map((m) => {
              const selected = m.id === activeId;
              const statusHtml = m.lastOk === false
                ? `<span class="tag tag-danger">异常：${esc(m.lastError || "超时")}</span>`
                : m.lastOk === true
                  ? `<span>可达</span>`
                  : `<span class="muted">待采样</span>`;
              return `
                <tr data-row-id="${esc(m.id)}" style="${selected ? "background:var(--bg-subtle);" : ""}">
                  <td>
                    <a href="javascript:void(0)" data-select="${esc(m.id)}" style="font-weight:500;">${esc(m.name)}</a>
                    ${!m.isPublic ? `<span class="tag" style="margin-left:6px;">私有</span>` : ""}
                  </td>
                  <td class="mono muted">${esc(m.host)}:${m.port}</td>
                  <td>${statusHtml}</td>
                  <td class="num-col mono">${m.lastMs !== null ? `${Math.round(m.lastMs)} ms` : "—"}</td>
                  <td class="mono muted" style="font-size:12px;">${formatTime(m.lastAt)}</td>
                  <td class="num-col">
                    <button class="btn btn-sm" data-check="${esc(m.id)}" type="button">检测</button>
                    ${m.owned ? `<button class="btn btn-sm btn-danger" data-del="${esc(m.id)}" type="button" style="margin-left:4px;">删除</button>` : ""}
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;

    listWrap.querySelectorAll("[data-select]").forEach((a) => {
      a.addEventListener("click", () => loadDetail(a.dataset.select));
    });
    listWrap.querySelectorAll("[data-check]").forEach((b) => {
      b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          const r = await apiJson(`/api/monitors/${encodeURIComponent(b.dataset.check)}/check`, {
            method: "POST",
            headers: authHeaders(),
          });
          toast(r.result.ok ? `握手成功：${r.result.ms} ms` : `连接失败：${r.result.error}`);
          await loadList();
        } catch (e) {
          toast(e.message);
        } finally {
          b.disabled = false;
        }
      });
    });
    listWrap.querySelectorAll("[data-del]").forEach((b) => {
      let armed = false;
      let timer = null;
      b.addEventListener("click", async () => {
        if (!armed) {
          armed = true;
          b.textContent = "确认删除";
          timer = setTimeout(() => {
            armed = false;
            b.textContent = "删除";
          }, 3000);
          return;
        }
        clearTimeout(timer);
        b.disabled = true;
        try {
          await apiJson(`/api/monitors/${encodeURIComponent(b.dataset.del)}`, {
            method: "DELETE",
            headers: authHeaders(),
          });
          toast("已删除监控节点");
          if (activeId === b.dataset.del) activeId = null;
          if (!isStale()) await loadList();
        } catch (e) {
          toast(e.message);
          b.disabled = false;
        }
      });
    });
  }

  async function loadDetail(id) {
    activeId = id;
    detailWrap.style.display = "block";
    renderList();
    detailWrap.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在加载历史曲线…</div>`;
    try {
      const res = await apiJson(`/api/monitors/${encodeURIComponent(id)}?range=${activeRange}`, {
        headers: authHeaders(),
      });
      const m = res.monitor;
      const s = res.summary;
      detailWrap.innerHTML = `
        <div class="section-head">
          <div>
            <h2 class="section-title">${esc(m.name)} <span class="mono muted" style="font-weight:400;font-size:13px;">${esc(m.host)}:${m.port}</span></h2>
          </div>
          <div class="segmented" id="mon-range">
            ${["24h", "5d", "30d", "1y"].map((r) => `<button type="button" class="${r === activeRange ? "active" : ""}" data-range="${r}">${r === "24h" ? "24 小时" : r === "5d" ? "5 天" : r === "30d" ? "30 天" : "1 年"}</button>`).join("")}
          </div>
        </div>
        <div class="stat-strip" style="margin-bottom:16px;">
          <div class="stat-cell"><div class="stat-label">可用率</div><div class="stat-val mono">${s.uptimePct !== null ? `${s.uptimePct}%` : "—"}</div></div>
          <div class="stat-cell"><div class="stat-label">平均延迟</div><div class="stat-val mono">${s.avgMs !== null ? `${s.avgMs} ms` : "—"}</div></div>
          <div class="stat-cell"><div class="stat-label">最小 / 最大</div><div class="stat-val mono">${s.minMs !== null ? `${Math.round(s.minMs)} / ${Math.round(s.maxMs)} ms` : "—"}</div></div>
          <div class="stat-cell"><div class="stat-label">采样次数</div><div class="stat-val mono">${s.samples}</div></div>
        </div>
        ${renderHistoryChartSvg(res.series)}
      `;
      detailWrap.querySelectorAll("#mon-range button").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeRange = btn.dataset.range;
          loadDetail(id);
        });
      });
    } catch (e) {
      detailWrap.innerHTML = `<div class="notice notice-danger"><span>${esc(e.message)}</span></div>`;
    }
  }

  root.querySelector("#btn-toggle-create").addEventListener("click", () => {
    createPanel.style.display = createPanel.style.display === "none" ? "block" : "none";
  });
  root.querySelector("#btn-cancel-create").addEventListener("click", () => {
    createPanel.style.display = "none";
  });
  root.querySelector("#mon-create-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      name: root.querySelector("#mon-name").value.trim(),
      host: root.querySelector("#mon-host").value.trim(),
      port: Number(root.querySelector("#mon-port").value),
      isPublic: root.querySelector("#mon-public").value === "1",
    };
    try {
      const res = await apiJson("/api/monitors", {
        method: "POST",
        headers: { "content-type": "application/json", ...authHeaders() },
        body: JSON.stringify(payload),
      });
      toast("已创建并完成首次检测");
      createPanel.style.display = "none";
      e.target.reset();
      root.querySelector("#mon-port").value = "443";
      activeId = res.data?.id || null;
      await loadList();
    } catch (err) {
      toast(err.message);
    }
  });

  root.querySelectorAll("#mon-filter button").forEach((btn) => {
    btn.addEventListener("click", () => {
      filterMine = btn.dataset.mine === "1";
      root.querySelectorAll("#mon-filter button").forEach((b) => b.classList.toggle("active", b === btn));
      loadList();
    });
  });

  root.querySelector("#btn-copy-token").addEventListener("click", () => copyText(getOwnerToken(), "已复制管理令牌"));
  root.querySelector("#btn-save-token").addEventListener("click", () => {
    const val = root.querySelector("#mon-token-input").value.trim();
    if (val.length < 8) { toast("令牌至少 8 位"); return; }
    setOwnerToken(val);
    toast("已切换管理令牌");
    loadList();
  });

  loadList();
}
