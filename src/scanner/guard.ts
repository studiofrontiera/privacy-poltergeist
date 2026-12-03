import { promises as dns } from "node:dns";
import net from "node:net";

/** Reject URLs that point at private networks (SSRF guard for the public scanner). */
export async function assertPublicUrl(input: string): Promise<URL> {
  const u = new URL(/^https?:\/\//i.test(input) ? input : "https://" + input);
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Only http(s) URLs");
  if (u.username || u.password) throw new Error("No credentials in URL");
  const host = u.hostname;
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error("Private host");
  const ips = net.isIP(host) ? [host] : await dns.resolve4(host).catch(() => [] as string[]);
  if (!ips.length) throw new Error("Host does not resolve");
  for (const ip of ips) if (isPrivate(ip)) throw new Error("Private address");
  return u;
}

export function isPrivate(ip: string): boolean {
  const p = ip.split(".").map(Number);
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}
