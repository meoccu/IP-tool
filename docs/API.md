# API 接口文档

所有 `/api/*` 接口均返回 JSON，错误统一为 `{ "ok": false, "error": "..." }`。

## 快捷端点

| 方法与路径 | 响应类型 | 说明 |
|---|---|---|
| `GET /ip` | `text/plain` | 返回访客公网 IP |
| `GET /geo?ip=8.8.8.8` | `text/plain` | 返回 4 行摘要：IP、归属地、ASN/组织、类型与风控值 |
| `GET /json?ip=8.8.8.8` | `application/json` | 返回完整多源诊断报告 |
| `GET /card.svg?ip=8.8.8.8&theme=light` | `image/svg+xml` | 动态 SVG 信息卡片（`theme=light\|dark`） |

## IP 与环境接口

| 方法与路径 | 参数 / Body | 说明 |
|---|---|---|
| `GET /api/health` | — | 服务健康与可选增强源状态 |
| `GET /api/me` | `?ip=&device=` | 当前访客完整诊断，传 `device` 哈希用于近 30 天共享人数统计 |
| `GET /api/ip/:target` | `?refresh=1` | 查询 IPv4 / IPv6 或域名（自动 DoH 解析） |
| `POST /api/ip/batch` | `{ "ips": ["..."] }` | 批量摘要（最多 50 条） |
| `POST /api/rdns/batch` | `{ "ips": ["..."] }` | 批量 PTR 反向解析（最多 50 条） |
| `GET /api/env/cf` | — | 接入边缘节点连接视角（Colo / HTTP / TLS / RTT / 请求头） |
| `POST /api/turnstile/verify` | `{ "token": "..." }` | Turnstile 服务端核验（需配置 `TURNSTILE_SECRET`） |

## BGP / ASN 接口

| 方法与路径 | 参数 | 说明 |
|---|---|---|
| `GET /api/asn/:asn` | `AS16509` 或 `16509` | ASN 概览、宣告前缀、BGP 邻居、WHOIS、PeeringDB、可选 Radar |
| `GET /api/prefix` | `?q=35.72.0.0/13` | 前缀宣告状态、RIR 注册国、路由历史、WHOIS |

## 多地探测与 TCP 接口

| 方法与路径 | Body | 说明 |
|---|---|---|
| `GET /api/probe/presets` | — | 获取内置多地区节点分组 |
| `POST /api/probe` | `{ "type": "ping\|traceroute\|mtr\|dns\|http", "target": "1.1.1.1", "preset": "global" }` | 创建全球分布式探测任务，返回 `id` |
| `GET /api/probe/:id` | — | 轮询探测结果 |
| `POST /api/probe/tcp` | `{ "host": "1.1.1.1", "port": 443 }` | 单点 TCP 三次握手延迟（禁止内网/环回/保留地址与 SMTP 端口） |

## 网上邻居与服务器监控（D1）

| 方法与路径 | Header / 参数 / Body | 说明 |
|---|---|---|
| `GET /api/neighbors` | `?scope=net\|ip` | 读取当前网段或同 IP 留言 |
| `POST /api/neighbors` | `{ "scope": "net", "nickname": "...", "body": "..." }` | 发布留言（1–400 字，限流保护） |
| `GET /api/monitors` | `X-Owner-Token`（可选），`?mine=1` | 获取监控列表 |
| `POST /api/monitors` | `X-Owner-Token`，`{ "name", "host", "port", "isPublic" }` | 新建监控并立即首检 |
| `GET /api/monitors/:id` | `?range=24h\|5d\|30d\|1y` | 获取监控详情与历史趋势序列 |
| `POST /api/monitors/:id/check` | — | 立即执行一次 TCP 检测 |
| `DELETE /api/monitors/:id` | `X-Owner-Token` | 删除当前令牌名下的监控项 |
