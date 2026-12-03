import trackersData from "../data/trackers.json" with { type: "json" };

export type TrackerInfo = { owner: string; category: string; country: string; domain: string };

const MULTI_PART_TLDS = new Set([
  "co.uk", "com.br", "com.ar", "com.mx", "com.au", "co.jp", "com.co", "com.pe", "co.nz", "com.tr", "co.in", "com.cn", "cl.cl",
]);

/** Registrable domain ("eTLD+1"), good enough for tracker matching. */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(lastTwo)) return parts.slice(-3).join(".");
  return lastTwo;
}

const TRACKERS = (trackersData as any).trackers as Record<string, { owner: string; category: string; country: string; pathHint?: string[] }>;
const CMPS: string[] = (trackersData as any).consentManagers;

/** Match a request URL against the tracker map (longest host suffix wins; pathHint narrows broad domains). */
export function matchTracker(rawUrl: string): TrackerInfo | null {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const labels = host.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const candidate = labels.slice(i).join(".");
    const t = TRACKERS[candidate];
    if (!t) continue;
    if (t.pathHint && !t.pathHint.some((p) => u.pathname.startsWith(p))) continue;
    return { owner: t.owner, category: t.category, country: t.country, domain: candidate };
  }
  return null;
}

export function isConsentManager(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return CMPS.some((d) => host === d || host.endsWith("." + d));
  } catch { return false; }
}
