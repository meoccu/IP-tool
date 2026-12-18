/** IP 地址解析、校验、分类 */

export type IPVersion = 4 | 6;

export interface ParsedIP {
  version: IPVersion;
  /** 规范化文本（v6 为压缩小写形式） */
  text: string;
  /** v4: 4 字节；v6: 16 字节 */
  bytes: number[];
}

export function parseIPv4(s: string): number[] | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    if (p.length > 1 && p.startsWith("0")) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

export function parseIPv6(input: string): number[] | null {
  let s = input.trim().toLowerCase();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (!/^[0-9a-f:.]+$/.test(s) || !s.includes(":")) return null;

  // 末尾内嵌 IPv4
  let tail: number[] = [];
  const lastColon = s.lastIndexOf(":");
  const maybeV4 = s.slice(lastColon + 1);
  if (maybeV4.includes(".")) {
    const v4 = parseIPv4(maybeV4);
    if (!v4) return null;
    tail = v4;
    s = s.slice(0, lastColon + 1) + "0:0";
  }
  const dbl = s.split("::");
  if (dbl.length > 2) return null;
  const head = dbl[0] ? dbl[0].split(":") : [];
  const rest = dbl.length === 2 && dbl[1] ? dbl[1].split(":") : [];
  const groupsNeeded = 8 - head.length - rest.length;
  if (dbl.length === 1 && head.length !== 8) return null;
  if (dbl.length === 2 && groupsNeeded < 1) return null;
  const groups = [...head, ...(dbl.length === 2 ? Array(groupsNeeded).fill("0") : []), ...rest];
  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 0xff);
  }
  if (tail.length) bytes.splice(12, 4, ...tail);
  return bytes.length === 16 ? bytes : null;
}

export function formatIPv6(bytes: number[]): string {
  const groups: number[] = [];
  for (let i = 0; i < 16; i += 2) groups.push((bytes[i] << 8) | bytes[i + 1]);
  // 最长连续 0 段压缩
  let bestStart = -1, bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) { i++; continue; }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen && j - i >= 2) { bestStart = i; bestLen = j - i; }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestStart < 0) return hex.join(":");
  const left = hex.slice(0, bestStart).join(":");
  const right = hex.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
}

export function parseIP(input: string): ParsedIP | null {
  const s = input.trim();
  const v4 = parseIPv4(s);
  if (v4) return { version: 4, text: v4.join("."), bytes: v4 };
  const v6 = parseIPv6(s);
  if (v6) {
    // IPv4-mapped 归一到 v4
    if (v6.slice(0, 10).every((b) => b === 0) && v6[10] === 0xff && v6[11] === 0xff) {
      const b = v6.slice(12);
      return { version: 4, text: b.join("."), bytes: b };
    }
    return { version: 6, text: formatIPv6(v6), bytes: v6 };
  }
  return null;
}

interface Range { bytes: number[]; prefix: number; label: string }

function cidr(s: string, label: string): Range {
  const [addr, p] = s.split("/");
  const ip = parseIP(addr)!;
  return { bytes: ip.bytes, prefix: Number(p), label };
}

const V4_SPECIAL: Range[] = [
  cidr("0.0.0.0/8", "本网络"),
  cidr("10.0.0.0/8", "私有地址"),
  cidr("100.64.0.0/10", "运营商级 NAT"),
  cidr("127.0.0.0/8", "环回地址"),
  cidr("169.254.0.0/16", "链路本地"),
  cidr("172.16.0.0/12", "私有地址"),
  cidr("192.0.0.0/24", "IETF 协议分配"),
  cidr("192.0.2.0/24", "文档示例"),
  cidr("192.88.99.0/24", "6to4 中继"),
  cidr("192.168.0.0/16", "私有地址"),
  cidr("198.18.0.0/15", "基准测试"),
  cidr("198.51.100.0/24", "文档示例"),
  cidr("203.0.113.0/24", "文档示例"),
  cidr("224.0.0.0/4", "组播"),
  cidr("240.0.0.0/4", "保留地址"),
];

const V6_SPECIAL: Range[] = [
  cidr("::/128", "未指定地址"),
  cidr("::1/128", "环回地址"),
  cidr("64:ff9b::/96", "NAT64"),
  cidr("100::/64", "丢弃前缀"),
  cidr("2001:db8::/32", "文档示例"),
  cidr("fc00::/7", "唯一本地地址"),
  cidr("fe80::/10", "链路本地"),
  cidr("ff00::/8", "组播"),
];

function inRange(bytes: number[], r: Range): boolean {
  if (bytes.length !== r.bytes.length) return false;
  let bits = r.prefix;
  for (let i = 0; i < bytes.length && bits > 0; i++) {
    const take = Math.min(8, bits);
    const mask = (0xff << (8 - take)) & 0xff;
    if ((bytes[i] & mask) !== (r.bytes[i] & mask)) return false;
    bits -= take;
  }
  return true;
}

/** 返回非公网地址的说明；公网地址返回 null */
export function specialRange(ip: ParsedIP): string | null {
  const list = ip.version === 4 ? V4_SPECIAL : V6_SPECIAL;
  for (const r of list) if (inRange(ip.bytes, r)) return r.label;
  if (ip.version === 6 && (ip.bytes[0] & 0xe0) !== 0x20) return "非全球单播地址";
  if (ip.text === "255.255.255.255") return "广播地址";
  return null;
}

/** 邻居聚合网段：v4 /24，v6 /64 */
export function neighborNet(ip: ParsedIP): string {
  if (ip.version === 4) return `${ip.bytes.slice(0, 3).join(".")}.0/24`;
  const b = [...ip.bytes.slice(0, 8), ...Array(8).fill(0)];
  return `${formatIPv6(b)}/64`;
}

/** 展示打码：1.2.3.* / 2001:db8:1:2::* */
export function maskIP(ip: ParsedIP): string {
  if (ip.version === 4) return `${ip.bytes.slice(0, 3).join(".")}.*`;
  const g: string[] = [];
  for (let i = 0; i < 8; i += 2) g.push(((ip.bytes[i] << 8) | ip.bytes[i + 1]).toString(16));
  return `${g.join(":")}::*`;
}

/** PTR 查询名 */
export function reverseName(ip: ParsedIP): string {
  if (ip.version === 4) return `${[...ip.bytes].reverse().join(".")}.in-addr.arpa`;
  const nibbles: string[] = [];
  for (const b of ip.bytes) nibbles.push((b >> 4).toString(16), (b & 0xf).toString(16));
  return `${nibbles.reverse().join(".")}.ip6.arpa`;
}

/** DNSBL 查询前缀（v4 反序八位组） */
export function dnsblLabel(ip: ParsedIP): string | null {
  if (ip.version !== 4) return null;
  return [...ip.bytes].reverse().join(".");
}

/** v4 十进制整数表示（ping0 的 “IP 地址(数字)”） */
export function ipv4ToNumber(ip: ParsedIP): string | null {
  if (ip.version !== 4) return null;
  return String(((ip.bytes[0] << 24) >>> 0) + (ip.bytes[1] << 16) + (ip.bytes[2] << 8) + ip.bytes[3]);
}

export function isValidHostname(h: string): boolean {
  if (h.length > 253) return false;
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\.?$/i.test(h);
}

export function parseCIDR(s: string): { ip: ParsedIP; prefix: number } | null {
  const [a, p] = s.split("/");
  const ip = parseIP(a ?? "");
  if (!ip) return null;
  const max = ip.version === 4 ? 32 : 128;
  const prefix = p === undefined ? max : Number(p);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) return null;
  return { ip, prefix };
}

export function parseASN(s: string): number | null {
  const m = /^(?:as)?(\d{1,10})$/i.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 && n < 4294967296 ? n : null;
}
