# AGENTS.md — AI 接手指南

本文档面向随时接手本项目的 AI 代理或开发者，说明架构边界、视觉规范、验证命令与部署步骤。

- 开源仓库：`https://github.com/meoccu/IP-tool`
- 在线实例：`https://www.ipv6.dog`
- 协议：All Rights Reserved（仅限源码查阅与学习，除作者外禁止部署）
- 作者：砂糖橘猫 · 博客 `www.qwq.cool` · 邮箱 `info@limecn.com`

## 1. 目录结构

- `wrangler.jsonc` / `package.json` / `tsconfig.json` / `worker-configuration.d.ts`
- `migrations/0001_init.sql` — D1 数据库表结构（监控、小时汇总、邻居留言、共享人数观测）
- `src/` — Cloudflare Worker 后端（Hono + TypeScript）
  - `src/index.ts` — HTTP 入口 + Cron `scheduled` 处理器（每 5 分钟探测、每日 03:17 UTC 清理）
  - `src/env.ts` — 绑定与可选密钥类型（改 `wrangler.jsonc` 后执行 `npm run types`）
  - `src/lib/ip.ts` — IPv4/IPv6/CIDR/ASN 解析、保留网段判别、打码、PTR/DNSBL 生成
  - `src/lib/http.ts` — 带超时/边缘缓存的 fetch 封装、`settle` 容错、Cache API、SHA-256 与常量时间比对
  - `src/lib/clientIp.ts` — 访客 IP 提取与 `RL_LOOKUP`/`RL_WRITE` 限流
  - `src/sources/geo.ts` — 地理数据源（ip-api.com、ip.sb、geojs.io、ipinfo.io、ip.guide、ipapi.is、RIPEstat）
  - `src/sources/network.ts` — 网络与情报源（RIPEstat BGP/RIR/WHOIS/History、RDAP 回退、PeeringDB、DoH PTR/DNSBL、Tor 内存热表、AbuseIPDB、Cloudflare Radar）
  - `src/sources/globalping.ts` — Globalping 多地 Ping / Trace / MTR / DNS / HTTP
  - `src/services/risk.ts` — 透明风控评分（0–100）、纯净度分级、原生/广播判别、类型识别、适用场景建议
  - `src/services/ipLookup.ts` — 流水线并发编排（首波快源获 ASN 后立即并行触发第二波）、地理共识、批量摘要、设备观测写入
  - `src/services/monitor.ts` — SSRF 防护校验、`cloudflare:sockets` TCP 握手测速、D1 落库与小时聚合
  - `src/services/cardSvg.ts` — 苹果极简风格动态 SVG 卡片
  - `src/routes/*.ts` — 路由模块：`ip.ts`、`bgp.ts`、`probe.ts`、`neighbors.ts`、`monitors.ts`
- `public/` — 无构建原生 ES Module 前端（Workers Static Assets 直接托管）
  - `index.html`、`styles.css`、`vendor/leaflet.js`、`vendor/leaflet.css`
  - `js/app.js`、`js/i18n.js`、`js/icons.js`、`js/api.js`、`js/clientProbes.js`
  - `js/views/*.js` — 11 个独立页面视图（含关于页）
- `scripts/smoke.mjs` — 18 项端到端后端冒烟测试
- `docs/API.md`、`docs/RESEARCH.md`

## 2. 前端视觉红线

后续修改 `public/` 时，必须严格遵守以下七条设计约束（原生 macOS Mail / iCloud / Apple Legal 质感）：

1. **动机**：任何渐变、阴影、模糊或动画，若不传达状态变化或引导视线，全部删掉。
2. **眉标**：禁止在普通标题上方加 `// 01 — STATUS: OPTIMAL` 类装饰性斜杠编号。
3. **状态**：禁止对静态内容放呼吸绿点、LIVE/VERIFIED/SYNCED 假状态徽章；状态标仅留给报错/逾期/高风险等异常。
4. **泄露**：严禁在用户界面暴露技术栈或提示词（如“纯前端本地运行/无后端/Workers/Hono/D1”）。
5. **文案**：删除营销尬词，只写直白动词（如“查询”、“新建监控”、“发布留言”）。
6. **容器**：禁止卡片套卡片与彩色顶部色条，优先用留白、字号层级和 `1px` 细分割线分层。
7. **图标与场景**：禁止用 Emoji 当界面图标，统一使用 `public/js/icons.js` 的 `1.5px` 单色线性图标（仅首页 IP 副标题前保留一处 18×13 SVG 小国旗）。

## 3. 常用开发与验证命令

```bash
npm run typecheck                             # 类型检查（修改 src/ 后必跑）
npm run types                                 # 更新绑定类型（修改 wrangler.jsonc 后必跑）
npx wrangler d1 migrations apply ip-tool --local
npm run dev                                   # 本地启动（http://127.0.0.1:8787）
npm run smoke                                 # 运行 18 项后端冒烟测试
```
