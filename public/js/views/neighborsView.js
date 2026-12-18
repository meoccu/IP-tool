/** 网上邻居留言板（按同 IP 或同 /24 / /64 网段分组，内置 DawnUI 字数环） */
import { apiJson, bindCountRing, esc, formatTime, toast } from "../api.js";
import { L } from "../i18n.js";
import { icon } from "../icons.js";

export function renderNeighborsView(root, isStale = () => false) {
  let scope = "net"; // "net" | "ip"

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${L("网上邻居", "Subnet Neighbors")}</h1>
        <p class="page-desc">${L("与同一 IP 或同一网段（IPv4 /24、IPv6 /64）的访客互通留言，识别合租出口或同机房邻居。", "Leave notes for visitors sharing your exact IP or subnet (IPv4 /24, IPv6 /64).")}</p>
      </div>
      <div class="segmented" id="nb-scope">
        <button type="button" class="active" data-scope="net">${L("同网段（/24）", "Same Subnet")}</button>
        <button type="button" data-scope="ip">${L("完全同 IP", "Exact IP")}</button>
      </div>
    </div>

    <div id="nb-meta"></div>

    <section class="section">
      <form id="nb-form">
        <div class="toolbar-row" style="margin-bottom:10px;">
          <input class="input" id="nb-nick" maxlength="24" style="width:200px;" placeholder="${L("昵称（可选，默认匿名邻居）", "Nickname (optional)")}" />
        </div>
        <textarea class="textarea" id="nb-body" placeholder="${L("向同网段邻居留一条消息…", "Write a note for neighbors on this subnet…")}"></textarea>
        <div class="composer-foot">
          <div class="count-ring-wrap" id="nb-ring"></div>
          <button class="btn btn-primary" id="nb-submit" type="submit">${L("发布留言", "Post Note")}</button>
        </div>
      </form>
    </section>

    <section class="section">
      <div class="section-head">
        <h2 class="section-title">${L("最近留言", "Recent Notes")}</h2>
        <button class="btn btn-sm" id="nb-refresh" type="button">${icon("refresh", 13)}${L("刷新", "Refresh")}</button>
      </div>
      <div id="nb-list"></div>
    </section>
  `;

  const metaEl = root.querySelector("#nb-meta");
  const listEl = root.querySelector("#nb-list");
  const bodyInput = root.querySelector("#nb-body");
  const nickInput = root.querySelector("#nb-nick");
  const submitBtn = root.querySelector("#nb-submit");
  const updateRing = bindCountRing(bodyInput, root.querySelector("#nb-ring"), 400);

  async function load() {
    listEl.innerHTML = `<div class="loading-line"><span class="spinner"></span>正在读取留言…</div>`;
    try {
      const res = await apiJson(`/api/neighbors?scope=${scope}`);
      if (isStale()) return;
      metaEl.innerHTML = `
        <div class="notice">
          <span>当前频道：<strong class="mono">${esc(res.scopeKey)}</strong> · 你的展示标识：<strong class="mono">${esc(res.yourMaskedIp)}</strong></span>
        </div>
      `;
      const msgs = res.messages || [];
      if (!msgs.length) {
        listEl.innerHTML = `<div class="muted">该网段暂时没有留言，发出第一条吧。</div>`;
        return;
      }
      listEl.innerHTML = msgs.map((m) => `
        <article class="msg-item">
          <div class="msg-head">
            <span class="msg-author">${esc(m.nickname)} <span class="mono subtle" style="font-weight:400;font-size:12px;">${esc(m.ip_masked)}</span></span>
            <span class="msg-meta mono">${formatTime(m.created_at)}</span>
          </div>
          <div class="msg-body">${esc(m.body)}</div>
        </article>
      `).join("");
    } catch (e) {
      listEl.innerHTML = `<div class="notice notice-danger"><span>${esc(e.message)}</span></div>`;
    }
  }

  root.querySelectorAll("#nb-scope button").forEach((btn) => {
    btn.addEventListener("click", () => {
      scope = btn.dataset.scope;
      root.querySelectorAll("#nb-scope button").forEach((b) => b.classList.toggle("active", b === btn));
      load();
    });
  });

  root.querySelector("#nb-refresh").addEventListener("click", load);

  root.querySelector("#nb-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = bodyInput.value.trim();
    if (!text) { toast("请输入留言内容"); return; }
    if ([...text].length > 400) { toast("留言不能超过 400 字"); return; }
    submitBtn.disabled = true;
    try {
      await apiJson("/api/neighbors", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope, nickname: nickInput.value.trim(), body: text }),
      });
      bodyInput.value = "";
      updateRing();
      toast("留言已发布");
      await load();
    } catch (err) {
      toast(err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  load();
}
