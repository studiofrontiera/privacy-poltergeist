import { createHash } from "node:crypto";
import { matchTracker, registrableDomain } from "../scanner/domains.js";

export type Phase = "before-consent" | "after-consent";
export type ReqRecord = { url: string; host: string; body?: string; phase: Phase };

export type DataKind =
  | "page-url" | "page-title" | "referrer" | "persistent-id" | "click-id"
  | "device" | "location" | "email" | "email-hash" | "phone" | "phone-hash" | "search-query"
  | "ip-address" | "session-replay";

export const DATA_LABEL: Record<DataKind, string> = {
  "page-url": "Pages you visit",
  "page-title": "Page titles",
  "referrer": "Where you came from",
  "persistent-id": "Your tracking ID",
  "click-id": "Ad click ID",
  "device": "Device & screen",
  "location": "Location",
  "email": "E-mail (plain text)",
  "email-hash": "E-mail (hashed)",
  "phone": "Phone (plain text)",
  "phone-hash": "Phone (hashed)",
  "search-query": "What you search",
  "ip-address": "IP address (approx. location)",
  "session-replay": "Clicks, scrolls & typing",
};

export type Flow = {
  owner: string; category: string; country: string; phase: Phase;
  data: DataKind[];
  examples: { kind: DataKind; param: string }[];
  requests: number;
};

export type IdSync = { from: string; to: string; sample: string };

const P: [DataKind, RegExp][] = [
  ["page-url", /^(dl|url|u|page_?url|location|loc|href|c7|ns__p|sourceurl|topurl|page|pg|landing_?url|referrer_?url|context\.page\.url)$/i],
  ["page-title", /^(dt|title|page_?title|c8|tl)$/i],
  ["referrer", /^(dr|ref|referrer|r|rf|referer)$/i],
  ["persistent-id", /^(cid|uid|_?fbp|fbc|_?ga|auid|ttp|_?ttp|puid|muid|mid|user_?id|client_?id|vid|visitor_?id|anonymous_?id|anon_?id|device_?id|sid|_?gid|ajs_anonymous_id|ns_ak|c12|pmuid|tluid|cookie_?id|external_?id|uuid|tuid|zwmc|taboola_hm)$/i],
  ["click-id", /^(gclid|fbclid|ttclid|msclkid|dclid|gbraid|wbraid|li_fat_id|epik)$/i],
  ["device", /^(sr|vp|sd|ul|de|screen|sh|sw|scr|res|resolution|viewport|ua|uach|uafvl|uap|uapv|uam|platform|lang|language|tz|timezone|bw|bh|dpr|cd|color_?depth)$/i],
  ["location", /^(lat|lng|lon|latitude|longitude|geo|zip|postal_?code|city|region)$/i],
  ["search-query", /^(q|query|search|search_?term|search_?query)$/i],
];
const EMAIL_KEY = /(^|[\[_.])(em|email|e_?mail|mail|sha256_email|hashed_email|email_hash)\]?$/i;
const PHONE_KEY = /(^|[\[_.])(ph|phone|phone_number|tel|mobile|sha256_phone)\]?$/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
// hex digests, or base64/base64url digests (Google encodes SHA-256 this way), possibly prefixed like "tv.1~em."
const HASHLIKE = /[a-f0-9]{32,64}|[A-Za-z0-9_\-+\/]{40,}/i;
const HEX = /^[a-f0-9]{32}$|^[a-f0-9]{40}$|^[a-f0-9]{64}$/i;
const SYNC_RE = /(usersync|user-sync|user_sync|cookiesync|cookie-sync|cookie_sync|getuid|setuid|idsync|id-sync|idmatch|cm\.g\.doubleclick|\/sync\b|\/match\b|\/pixel\/sync|\/usermatch|\/um\?|\/cksync|\/rtset|\/csync)/i;

function params(r: ReqRecord): [string, string][] {
  const out: [string, string][] = [];
  try { new URL(r.url).searchParams.forEach((v, k) => out.push([k, v])); } catch { /* ignore */ }
  const b = r.body?.trim();
  if (b) {
    if (b.startsWith("{") || b.startsWith("[")) {
      try { flatten(JSON.parse(b), "", out); } catch { /* not json */ }
    } else if (b.includes("=")) {
      // GA4 batches several hits separated by newlines
      for (const line of b.split(/\r?\n/)) {
        try { new URLSearchParams(line).forEach((v, k) => out.push([k, v])); } catch { /* ignore */ }
      }
    }
  }
  return out;
}

function flatten(o: unknown, prefix: string, out: [string, string][], depth = 0) {
  if (depth > 5 || out.length > 400) return;
  if (o && typeof o === "object") {
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) flatten(v, Array.isArray(o) ? prefix : k, out, depth + 1);
  } else if (o !== null && o !== undefined && prefix) out.push([prefix, String(o)]);
}

/** Which personal-data categories does this one request carry? */
export function classifyRequest(r: ReqRecord, ctx: { siteHost: string; title?: string }): { kind: DataKind; param: string }[] {
  const found = new Map<DataKind, string>();
  const site = registrableDomain(ctx.siteHost);
  const add = (k: DataKind, p: string) => { if (!found.has(k)) found.set(k, p); };
  for (const [kRaw, v] of params(r)) {
    const k = kRaw.trim();
    const leaf = k.replace(/.*[\[.]/, "").replace(/\]$/, "");
    if (!v) continue;
    if (EMAIL_KEY.test(k) || EMAIL_KEY.test(leaf)) {
      if (EMAIL_RE.test(decodeSafe(v))) add("email", k); else if (HASHLIKE.test(v)) add("email-hash", k);
      continue;
    }
    if (PHONE_KEY.test(k) || PHONE_KEY.test(leaf)) {
      if (/^\+?[\d\s()-]{8,}$/.test(decodeSafe(v))) add("phone", k); else if (HASHLIKE.test(v)) add("phone-hash", k);
      continue;
    }
    if (EMAIL_RE.test(decodeSafe(v)) && !/^https?:/i.test(v)) { add("email", k); continue; }
    for (const [kind, re] of P) {
      if (!re.test(leaf)) continue;
      if (kind === "page-url" && !(v.includes(site) || /^https?:/i.test(v))) continue;
      if (kind === "referrer" && !/^https?:/i.test(v)) continue;
      if (kind === "search-query" && v.length < 2) continue;
      add(kind, k);
    }
    if (!found.has("page-url") && site && v.includes(site) && /^https?%3A|^https?:/i.test(v)) add("page-url", k);
    if (ctx.title && ctx.title.length > 8 && decodeSafe(v).includes(ctx.title.slice(0, 24))) add("page-title", k);
  }
  return Array.from(found.entries()).map(([kind, param]) => ({ kind, param }));
}

function decodeSafe(s: string) { try { return decodeURIComponent(s); } catch { return s; } }

/** Group requests into per-company flows (only known trackers). */
export function analyzeFlows(requests: ReqRecord[], ctx: { siteHost: string; title?: string }): { flows: Flow[]; idSyncs: IdSync[] } {
  const by = new Map<string, Flow>();
  const syncs = new Map<string, IdSync>();
  for (const r of requests) {
    const t = matchTracker(r.url);
    if (!t) continue;
    const key = t.owner;
    const f: Flow = by.get(key) ?? { owner: t.owner, category: t.category, country: t.country, phase: r.phase, data: ["ip-address"], examples: [{ kind: "ip-address", param: "every request" }], requests: 0 };
    if (t.category === "session-recording" && !f.data.includes("session-replay")) { f.data.push("session-replay"); f.examples.push({ kind: "session-replay", param: "recording script" }); }
    f.requests++;
    if (f.category === "tag-manager" && t.category !== "tag-manager") f.category = t.category;
    if (r.phase === "before-consent") f.phase = "before-consent";
    for (const c of classifyRequest(r, ctx)) {
      if (!f.data.includes(c.kind)) { f.data.push(c.kind); f.examples.push(c); }
    }
    by.set(key, f);

    // ID sync: endpoint looks like a sync AND (another tracker is referenced OR an ID is passed)
    if (SYNC_RE.test(r.url)) {
      let other = otherTrackerIn(r.url, t.owner);
      if (other && other === registrableDomain(ctx.siteHost)) other = `this site (${ctx.siteHost})`;
      const to = other ?? (classifyRequest(r, ctx).some((c) => c.kind === "persistent-id") ? "partner networks" : null);
      if (to) {
        const k = t.owner + ">" + to;
        if (!syncs.has(k)) syncs.set(k, { from: t.owner, to, sample: r.url.slice(0, 200) });
      }
    }
  }
  const order: DataKind[] = ["email", "phone", "email-hash", "phone-hash", "session-replay", "location", "persistent-id", "click-id", "page-url", "search-query", "page-title", "referrer", "device", "ip-address"];
  const flows = Array.from(by.values()).map((f) => ({ ...f, data: f.data.sort((a, b) => order.indexOf(a) - order.indexOf(b)) }));
  return { flows, idSyncs: Array.from(syncs.values()).slice(0, 20) };
}

function otherTrackerIn(url: string, self: string): string | null {
  let selfDomain = ""; try { selfDomain = registrableDomain(new URL(url).hostname); } catch { /* ignore */ }
  const dec = decodeSafe(decodeSafe(url));
  const hosts = dec.match(/https?:\/\/[a-z0-9.-]+/gi) ?? [];
  for (const h of hosts.slice(1)) {
    const t = matchTracker(h + "/");
    if (t) { if (t.owner !== self) return t.owner; continue; }
    const rd = registrableDomain(new URL(h).hostname);
    if (rd && rd !== selfDomain) return rd;
  }
  return null;
}

// ---------- Canary leak test ----------
export const CANARY = "poltergeist.canary@example.com";

export function canaryForms(email = CANARY): { how: string; value: string }[] {
  const e = email.trim().toLowerCase();
  const h = (alg: string) => createHash(alg).update(e).digest("hex");
  return [
    { how: "plain text", value: e },
    { how: "URL-encoded", value: encodeURIComponent(e) },
    { how: "Base64", value: Buffer.from(e).toString("base64").replace(/=+$/, "") },
    { how: "SHA-256 hash", value: h("sha256") },
    { how: "SHA-256 hash (Base64)", value: createHash("sha256").update(e).digest("base64").replace(/=+$/, "") },
    { how: "SHA-256 hash (Base64url)", value: createHash("sha256").update(e).digest("base64url") },
    { how: "SHA-1 hash", value: h("sha1") },
    { how: "MD5 hash", value: h("md5") },
  ];
}

export type Leak = { owner: string; host: string; how: string; phase: Phase; sample: string };

export function findLeaks(requests: ReqRecord[], siteHost: string, email = CANARY): Leak[] {
  const forms = canaryForms(email);
  const site = registrableDomain(siteHost);
  const seen = new Set<string>();
  const out: Leak[] = [];
  for (const r of requests) {
    if (registrableDomain(r.host) === site) continue;
    const hay = (r.url + "\n" + (r.body ?? "")).toLowerCase();
    const f = forms.find((x) => hay.includes(x.value.toLowerCase()));
    if (!f) continue;
    const owner = matchTracker(r.url)?.owner ?? registrableDomain(r.host);
    const k = owner + f.how;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ owner, host: r.host, how: f.how, phase: r.phase, sample: r.url.slice(0, 160) });
  }
  return out;
}
