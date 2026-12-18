/** 后端接口冒烟测试：针对本地 wrangler dev (默认 http://127.0.0.1:8787) */
const BASE = process.env.BASE_URL || "http://127.0.0.1:8787";

const results = [];

async function check(name, path, init = {}, assertFn) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, init);
    const ct = res.headers.get("content-type") || "";
    const body = ct.includes("json") ? await res.json() : await res.text();
    const ok = assertFn ? Boolean(assertFn(res, body)) : res.ok;
    results.push({ name, status: res.status, ms: Date.now() - t0, ok, detail: ok ? "OK" : JSON.stringify(body).slice(0, 180) });
    return body;
  } catch (e) {
    results.push({ name, status: 0, ms: Date.now() - t0, ok: false, detail: e.message });
    return null;
  }
}

await check("健康检查", "/api/health", {}, (r, b) => r.ok && b.ok === true);
await check("纯文本 /ip", "/ip", {}, (r, b) => r.ok && typeof b === "string" && b.trim().length > 0);
await check("纯文本 /geo (8.8.8.8)", "/geo?ip=8.8.8.8", {}, (r, b) => r.ok && b.includes("8.8.8.8"));
await check("SVG 卡片 /card.svg", "/card.svg?ip=8.8.8.8", {}, (r, b) => r.ok && b.includes("<svg") && b.includes("8.8.8.8"));
await check("单 IP 完整报告", "/api/ip/8.8.8.8", {}, (r, b) => r.ok && b.data?.ip === "8.8.8.8" && typeof b.data?.risk?.score === "number");
await check("域名自动解析查询", "/api/ip/one.one.one.one", {}, (r, b) => r.ok && b.resolvedFrom?.host === "one.one.one.one");
await check("批量 IP 摘要", "/api/ip/batch", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ ips: ["1.1.1.1", "8.8.8.8", "9.9.9.9"] }),
}, (r, b) => r.ok && b.count === 3);
await check("批量 rDNS 反查", "/api/rdns/batch", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ ips: ["1.1.1.1", "8.8.8.8"] }),
}, (r, b) => r.ok && b.data?.some((x) => x.ptr?.length > 0));
await check("Cloudflare 边缘视角", "/api/env/cf", {}, (r, b) => r.ok && b.data?.serverTime);
await check("ASN 拓扑查询 (AS16509)", "/api/asn/16509", {}, (r, b) => r.ok && b.data?.asn === 16509);
await check("IP 前缀 BGP 查询", "/api/prefix?q=35.72.0.0/13", {}, (r, b) => r.ok && b.data?.overview?.announced === true);
await check("边缘 TCP 探测 (8.8.8.8:443)", "/api/probe/tcp", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ host: "8.8.8.8", port: 443 }),
}, (r, b) => r.ok && b.result?.ok === true);
await check("SSRF 防护拦截内网", "/api/probe/tcp", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ host: "127.0.0.1", port: 80 }),
}, (r, b) => r.ok && b.result?.ok === false && String(b.result?.error).includes("非公网"));

// 邻居留言读写
await check("邻居留言写入", "/api/neighbors", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ scope: "net", nickname: "测试邻居", body: "冒烟测试消息" }),
}, (r, b) => r.status === 201 && b.ok === true);
await check("邻居留言读取", "/api/neighbors?scope=net", {}, (r, b) => r.ok && b.messages?.length >= 1);

// 监控 CRUD
const token = "smoke-test-token-12345";
const created = await check("创建监控节点", "/api/monitors", {
  method: "POST",
  headers: { "content-type": "application/json", "x-owner-token": token },
  body: JSON.stringify({ name: "Google DNS", host: "8.8.8.8", port: 443, isPublic: true }),
}, (r, b) => r.status === 201 && b.data?.id);

if (created?.data?.id) {
  const id = created.data.id;
  await check("获取监控详情与历史", `/api/monitors/${id}?range=24h`, {
    headers: { "x-owner-token": token },
  }, (r, b) => r.ok && b.series?.length >= 1);
  await check("删除监控节点", `/api/monitors/${id}`, {
    method: "DELETE",
    headers: { "x-owner-token": token },
  }, (r, b) => r.ok && b.ok === true);
}

console.table(results);
const failed = results.filter((r) => !r.ok);
if (failed.length) {
  console.error(`失败 ${failed.length} 项`);
  process.exit(1);
}
console.log(`全部 ${results.length} 项后端冒烟测试通过`);
