# IP-tool (IPv6.dog)

- 线上地址：[https://www.ipv6.dog](https://www.ipv6.dog)
- 源码仓库：[https://github.com/meoccu/IP-tool](https://github.com/meoccu/IP-tool)
- 许可协议：**保留所有权利（All Rights Reserved — 仅限源码查阅与学习，除作者本人外禁止任何形式的部署、托管或再分发）**

集高精度多源 IP 归属地对比、纯净度与透明风控评分、原生与住宅属性识别、BGP/ASN 拓扑、CIDR 子网计算、全球多地探测、出口分流、WebRTC/DNS 泄露检测、环境指纹交叉核验与定时服务器监控于一体的网络诊断平台，原生部署于 Cloudflare Workers。

## 功能总览

| 模块 | 能力说明 |
|---|---|
| **IP 诊断** | IPv4 / IPv6 / 域名自动解析；6 家独立地理库并发对比 + 实景地图；0–100% 透明风控值与逐项加分细则；原生 / 广播判别；家庭宽带 / 机房 / 商业 / 教育 / 移动识别；代理与 DNSBL 黑名单检测；6 大业务场景参考；双栈入口与共享人数观测 |
| **ASN 与前缀** | ASN 概览、IPv4/IPv6 宣告前缀、上下游 BGP 邻居、路由历史变更、WHOIS、PeeringDB 互联规模、可选 ASN 人机流量比与内置 IPv4 CIDR 子网计算器 |
| **批量与反查** | 单次最多 50 个 IP 批量归属地摘要与批量 rDNS（PTR）反查，支持列排序、CSV / JSON 导出 |
| **出口分流** | 浏览器并发直连 14 个国内外站点与纯 IPv4 / IPv6 探针，识别多出口分流与节点差异 |
| **多地探测** | 全球分布式 Ping（延迟柱状对比与丢包率）、Traceroute、MTR、DNS、HTTP，以及快速单点 TCP 端口握手测试 |
| **服务器监控** | 每 5 分钟定时 TCP 握手采样，支持 24 小时 / 5 天 / 30 天 / 1 年可用率与延迟趋势图，内置防 SSRF 公网校验 |
| **泄露检测** | 7 组国内外 STUN 服务器 WebRTC 泄露检测；多探针随机子域 DNS 泄露检测 |
| **环境指纹** | Canvas / WebGL / Audio / 字体与软硬件采集，交叉核验 IP 时区、语言、平台一致性与服务端握手视角 |
| **网上邻居** | 同 IP 或同 `/24`（IPv6 `/64`）网段留言板，IP 末段自动打码保护 |
| **接口与卡片** | 纯文本 `/ip`、`/geo`、`/json` 以及可嵌入 Markdown/HTML 的实时 `/card.svg` 卡片；顶栏一键中英双语 & 浅/深色切换 |

## 本地学习与验证（仅限查阅）

```bash
git clone https://github.com/meoccu/IP-tool.git
cd IP-tool
npm install
npm run typecheck
```

> **部署限制声明**：根据 [LICENSE](LICENSE)，除作者本人（砂糖橘猫）外，严禁任何个人或第三方将本项目（及其衍生版本）部署、托管或上线运行于任何服务器、云平台或边缘网络。

## 文档

- 接口文档：[docs/API.md](docs/API.md)
- AI / 开发者接手规范：[AGENTS.md](AGENTS.md)
- 数据源与架构调研：[docs/RESEARCH.md](docs/RESEARCH.md)

## 作者与许可协议

- 作者：**砂糖橘猫** · 博客：[www.qwq.cool](https://www.qwq.cool) · 邮箱：`info@limecn.com`
- 本项目采用 **[Source-Available / No-Deployment License（All Rights Reserved）](LICENSE)**：**源码公开仅供学习、研究与评分算法透明核验，除作者本人外禁止任何部署、托管、镜像、商业使用或再分发**。如需书面授权请联系 `info@limecn.com`。
