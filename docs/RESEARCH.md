# 逆向调研记录

调研日期：2026-12-18。目标：ping0.cc、ippure.com。原始材料在 `research/`（已被 .gitignore 排除大目录）。

## 方法与边界

| 目标 | 做法 | 结果 |
|---|---|---|
| ippure.com | 抓取 13 个页面与 39 个 JS chunk（`research/fetch_ippure.py` → `research/ippure_src/`），静态分析网络调用与 UI 文案（`research/api_calls.txt`） | 完成 |
| ping0.cc | 首页被 Cloudflare Turnstile 人机验证拦截（`research/ping0.html`）。按规则不绕过验证，改用公开资料整理功能清单 | 仅功能层面 |
| REA | 可在 Node ≥ 24.22.1 环境下运行 `npx -y rea-agents@latest analyze-javascript-application <dir> --detail complete --json` 做静态依赖图补充分析 | 可选补充 |

## ippure.com 观察到的实现（已确认）

- 前端：VitePress + Vue，`ipinfo.*.js` 经过 javascript-obfuscator 混淆。API 走 `api.ippure.com`，请求经 `security.*.js` 签名（`x-t` 头，失败重试 3 次）。
- 后端接口（私有，不可复用，仅作功能参照）：
  - `/api/info/ip-basic/{ip}` 基本信息；`/api/info/ip-risk/{ip}` 风险系数；`/api/info/ip-batch-abstract`（POST `{IPs:[]}`）批量摘要
  - `/api/info/asn/botclass/{asn}` ASN 人机流量比（数据形态与 Cloudflare Radar bot_class 一致）
  - `/api/info/ipleak/`、`/api/beacon/`、`/api/statistics`
  - `/api/gateway/bilibili?ip=` 国内库视角；`/api/gateway/cf`、`/api/cf-summary` Cloudflare 评估；`/api/gateway/turnstile`、`/api/gateway/recaptcha` 验证码评分
  - `/api/message/list|create`、`/api/user/*` 网上邻居留言
- 浏览器侧多源比对：`ipinfo.io`、`v6.ipinfo.io`、`ipapi.co`、`myip.ipip.net/json`
- 出口检测（IPOutbound）：对 12 个站点取 `https://{host}/cdn-cgi/trace`（chatgpt.com、sora.com、openai.com、claude.ai、perplexity.ai、cloudflare.com、cloudflareperf.com、gitlab.com、nodejs.org、coinbase.com、www.okx.com、qualcomm.cn）；`ipv4_cu.itdog.cn` / `ipv6_cu.itdog.cn`；网易 CDN `cdn-user-ip` 头、字节 `x-request-ip` 头；DNS 出口；WebRTC
- WebRTC：STUN 列表 bilibili、hitv、miwifi、google、cloudflare、twilio、nextcloud、blackberry、freeswitch；按 loopback / link-local / ULA / mapped / global 分类
- DNS 泄露（useDNS）：随机子域访问 `{r}.ipv4.surfsharkdns.com`、`{r}.u.fastly-analytics.com/debug_resolver`、`{r}.dns4.browserleaks.net`、`{r}.dns6.browserleaks.net`，得到解析器 IP 后批量查询
- 指纹：FingerprintJS v3 + JA3/JA4
- 风险等级文案：极度纯净 / 纯净 / 中性 / 轻度风险 / 中度风险 / 极度风险
- IP 属性文案：住宅IP、机房IP、商业宽带、教育IP、政府IP、原生IP、广播IP、家宽代理、公司代理、公开代理

## ping0.cc 功能清单（公开资料）

IP 归属地（v4/v6）、ASN 与企业、风控值（0–100%）、原生/广播、IP 类型（家宽/IDC/商宽/教育）、共享人数、适用场景（TikTok、跨境电商、社媒、AI）、ASN 页与历史、IP 段 / BGP、rDNS 反查、批量查询、多地 Ping、Trace、WebRTC、DNS 泄露、综合环境检测（时区/语言/字体与 IP 交叉校验、UA 与内核、Canvas/WebGL/Audio）、全球小鸡监控（24h/5d/30d/1y）、纯文本 `/geo` 与 JSON API、签名图。

## 我们的替代数据源

两站的核心数据库是私有的。本项目用公开数据源组合出同等字段，评分规则全部开源在 `src/services/risk.ts`：

| 字段 | 数据源 |
|---|---|
| 访客 IP / 地理 / ASN / 边缘节点 / RTT | Worker `request.cf` |
| 地理多源比对 | ip-api.com、ipinfo.io、ipwho.is、ipapi.is、RIPEstat maxmind-geo-lite |
| 代理 / VPN / Tor / 机房 / 滥用 | ipapi.is、ip-api.com（proxy/hosting/mobile）、Tor 出口列表、DNSBL（DoH 查询）、AbuseIPDB（可选密钥） |
| 原生 IP | RIPEstat rir-stats-country（注册国） vs 地理定位国 |
| ASN / 前缀 / 邻居 / whois | RIPEstat、PeeringDB |
| ASN 人机流量比 | Cloudflare Radar（可选 `CF_API_TOKEN`） |
| rDNS / DNS | Cloudflare DoH、Google DoH |
| 多地 Ping / Trace / MTR / DNS / HTTP | Globalping API |
| 共享人数 | 本站自有观测：近 30 天同 IP 不同设备指纹数（D1） |
| 监控 | Cron + `cloudflare:sockets` TCP 握手延迟，D1 存储 |
