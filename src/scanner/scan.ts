import type { Browser, BrowserContext, Page } from "playwright-core";
import { promises as dns } from "node:dns";
import geoip from "geoip-lite";
import { matchTracker, isConsentManager, registrableDomain, type TrackerInfo } from "./domains.js";
import { CANARY, type ReqRecord } from "../analysis/dataflow.js";

export type FingerprintHit = { technique: string; script: string; thirdParty: boolean };
export type LeakTestRun = { attempted: boolean; field?: string };

export type Phase = "before-consent" | "after-consent";

export type TrackerHit = TrackerInfo & {
  phase: Phase;
  hosts: string[];
  requests: number;
  sampleUrl: string;
  serverCountry?: string;
};

export type RawScan = {
  url: string;
  finalUrl: string;
  scannedAt: string;
  title: string;
  siteCountry?: string;
  consent: { bannerFound: boolean; acceptClicked: boolean; acceptText?: string; cmp?: string; hasRejectButton: boolean };
  trackers: TrackerHit[];
  cookiesBeforeConsent: { name: string; domain: string; thirdParty: boolean }[];
  thirdPartyHosts: string[];
  policy: { url?: string; text?: string };
  doNotSellLink: boolean;
  preTickedBoxes: string[];
  requests?: ReqRecord[];             // third-party requests (capped), used for data-flow analysis
  fingerprinting?: FingerprintHit[];
  leakTest?: LeakTestRun;
  sensitiveFields?: string[];         // e.g. "password", "card", "national-id"
  screenshot?: string; // base64 jpeg of the landing page
  errors: string[];
};

const ACCEPT_RE = /^(accept( all)?( cookies)?|allow( all)?( cookies)?|i agree|agree|ok(ay)?|got it|aceptar( todo| todas| cookies)?|acepto|permitir( todo| todas)?|de acuerdo|entendido|aceitar( todos| tudo| cookies)?|concordo|autorizar|akzeptieren|alle akzeptieren|tout accepter|accepter|accetta( tutto)?)\b/i;
const REJECT_RE = /(reject|decline|deny|refuse|rechazar|denegar|no acepto|recusar|rejeitar|ablehnen|refuser|rifiuta|only (necessary|essential)|solo (necesarias|esenciales))/i;
const POLICY_RE = /(privacy|privacidad|privacidade|datos personales|dados pessoais|datenschutz|confidentialit|protecci[oó]n de datos)/i;
const DNS_RE = /(do not sell|don.t sell|your privacy choices|no vender mis datos|opt[- ]out)/i;

async function collect(page: Page, sink: Map<string, { info: TrackerInfo; hosts: Set<string>; n: number; sample: string }>, firstParty: string, thirdParty: Set<string>) {
  page.on("request", (req) => {
    const url = req.url();
    if (!url.startsWith("http")) return;
    let host = "";
    try { host = new URL(url).hostname; } catch { return; }
    if (registrableDomain(host) !== firstParty) thirdParty.add(host);
    const t = matchTracker(url);
    if (!t) return;
    const key = t.owner + "|" + t.category;
    const e = sink.get(key) ?? { info: t, hosts: new Set<string>(), n: 0, sample: url };
    e.hosts.add(host); e.n++;
    sink.set(key, e);
  });
}

const MAX_REQ = 2000;
function record(page: Page, list: ReqRecord[], firstParty: string, phase: () => "before-consent" | "after-consent") {
  page.on("request", (req) => {
    if (list.length >= MAX_REQ) return;
    const url = req.url();
    if (!url.startsWith("http")) return;
    let host = "";
    try { host = new URL(url).hostname; } catch { return; }
    if (registrableDomain(host) === firstParty) return;
    let body: string | undefined;
    try { body = req.postData()?.slice(0, 4096) ?? undefined; } catch { body = undefined; }
    list.push({ url: url.slice(0, 3000), host, body, phase: phase() });
  });
}

// Runs in the page before any site script. Records fingerprinting APIs and which script called them.
const FP_INIT = `(() => {
  const hits = []; window.__ppfp = hits;
  const caller = () => { const s = (new Error().stack || "").split("\\n").map(l => (l.match(/(https?:\\/\\/[^\\s)]+?):\\d+:\\d+/) || [])[1]).filter(Boolean); return s.find(u => !u.includes("__pp")) || location.href; };
  const note = (t) => { if (hits.length < 200) hits.push({ t, s: caller() }); };
  try { const o = HTMLCanvasElement.prototype.toDataURL; HTMLCanvasElement.prototype.toDataURL = function () { if (this.width > 16 && this.height > 16) note("canvas"); return o.apply(this, arguments); }; } catch (e) {}
  try { const o = CanvasRenderingContext2D.prototype.getImageData; CanvasRenderingContext2D.prototype.getImageData = function () { note("canvas"); return o.apply(this, arguments); }; } catch (e) {}
  try { for (const C of [WebGLRenderingContext, typeof WebGL2RenderingContext !== "undefined" ? WebGL2RenderingContext : null]) { if (!C) continue; const o = C.prototype.getParameter; C.prototype.getParameter = function (p) { if (p === 37445 || p === 37446) note("webgl"); return o.apply(this, arguments); }; } } catch (e) {}
  try { const O = window.OfflineAudioContext; if (O) { window.OfflineAudioContext = function () { note("audio"); return new O(...arguments); }; window.OfflineAudioContext.prototype = O.prototype; } } catch (e) {}
  try { const md = navigator.mediaDevices; if (md && md.getUserMedia) { const o = md.getUserMedia.bind(md); md.getUserMedia = function (c) { if (c && c.audio) note("perm:microphone"); if (c && c.video) note("perm:camera"); return o(c); }; } } catch (e) {}
  try { const g = navigator.geolocation; if (g) { const a = g.getCurrentPosition.bind(g), w = g.watchPosition.bind(g); g.getCurrentPosition = function () { note("perm:location"); return a(...arguments); }; g.watchPosition = function () { note("perm:location"); return w(...arguments); }; } } catch (e) {}
  try { if (window.Notification && Notification.requestPermission) { const o = Notification.requestPermission.bind(Notification); Notification.requestPermission = function () { note("perm:notifications"); return o(...arguments); }; } } catch (e) {}
  try { let n = 0, t0 = 0; const o = CanvasRenderingContext2D.prototype.measureText; CanvasRenderingContext2D.prototype.measureText = function () { const now = Date.now(); if (now - t0 > 1000) { n = 0; t0 = now; } if (++n === 60) note("fonts"); return o.apply(this, arguments); }; } catch (e) {}
})();`;

// Time budget: the whole scan must finish inside the serverless limit, so every wait is capped by what is left.
let deadline = Date.now() + 50_000;
const left = (reserve = 0) => Math.max(0, deadline - Date.now() - reserve);
const cap = (ms: number, reserve = 0) => Math.max(1, Math.min(ms, left(reserve)));

// page.evaluate has no timeout; a busy page can hang it forever. Race it against a timer.
function ev<T = any>(target: { evaluate: (fn: any, arg?: any) => Promise<any> }, fn: any, fallback: any = [], ms = 5000): Promise<T> {
  return Promise.race([target.evaluate(fn).catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), cap(ms)))]);
}
function within<T>(p: Promise<T>, fallback: T, ms = 5000): Promise<T> {
  return Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

async function settle(page: Page, ms = 4000) {
  try { await page.waitForLoadState("networkidle", { timeout: cap(12000, 15000) }); } catch { /* busy sites never idle */ }
  await page.mouse.wheel(0, 1500).catch(() => {});
  await page.waitForTimeout(cap(ms, 12000));
}

async function findButtons(page: Page) {
  // Search main document and iframes (many CMPs render in iframes).
  const frames = page.frames();
  let accept: { frameIdx: number; text: string } | null = null;
  let reject = false;
  for (let i = 0; i < frames.length; i++) {
    const texts: string[] = await ev(frames[i], () =>
      Array.from(document.querySelectorAll("button, a[role=button], [role=button], input[type=button], input[type=submit], a"))
        .filter((el) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; })
        .map((el) => ((el as HTMLElement).innerText || (el as HTMLInputElement).value || "").trim().replace(/\s+/g, " "))
        .filter((t) => t.length > 0 && t.length < 40)
    ).catch(() => []);
    for (const t of texts) {
      if (!accept && ACCEPT_RE.test(t)) accept = { frameIdx: i, text: t };
      if (REJECT_RE.test(t)) reject = true;
    }
  }
  return { accept, reject, frames };
}

async function resolveCountry(host: string): Promise<string | undefined> {
  try {
    const [ip] = await Promise.race([dns.resolve4(host), new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error("dns timeout")), 1500))]);
    return geoip.lookup(ip)?.country || undefined;
  } catch { return undefined; }
}

export async function scanSite(browser: Browser, inputUrl: string, opts: { screenshot?: boolean; budgetMs?: number } = {}): Promise<RawScan> {
  deadline = Date.now() + (opts.budgetMs ?? Number(process.env.PP_BUDGET_MS || 42_000));
  const url = /^https?:\/\//.test(inputUrl) ? inputUrl : "https://" + inputUrl;
  const errors: string[] = [];
  const firstParty = registrableDomain(new URL(url).hostname);
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

  // ---- Pass 1: a first-time visitor who has NOT consented ----
  const ctx1: BrowserContext = await browser.newContext({ userAgent: ua, viewport: { width: 1280, height: 800 }, locale: "en-US", ignoreHTTPSErrors: Boolean(process.env.PP_IGNORE_TLS) });
  const before = new Map<string, any>();
  const thirdParty = new Set<string>();
  await ctx1.addInitScript(FP_INIT);
  const page1 = await ctx1.newPage();
  await collect(page1, before, firstParty, thirdParty);
  const requests: ReqRecord[] = [];
  let phase: "before-consent" | "after-consent" = "before-consent";
  record(page1, requests, firstParty, () => phase);
  let cmp: string | undefined;
  page1.on("request", (r) => { if (!cmp && isConsentManager(r.url())) cmp = new URL(r.url()).hostname; });
  try { await page1.goto(url, { waitUntil: "domcontentloaded", timeout: cap(25000, 15000) }); } catch (e: any) { errors.push("load: " + e.message.split("\n")[0]); }
  await settle(page1);
  console.log("[pp] loaded", Date.now() - (deadline - 42000));
  const finalUrl = page1.url();
  const title = await within(page1.title(), "");
  const screenshot = opts.screenshot ? (await page1.screenshot({ type: "jpeg", quality: 55 }).catch(() => null))?.toString("base64") : undefined;

  const cookies = (await within(ctx1.cookies(), [] as any[])).map((c) => ({ name: c.name, domain: c.domain, thirdParty: registrableDomain(c.domain.replace(/^\./, "")) !== firstParty }));

  const links: { t: string; h: string }[] = await ev(page1, () => Array.from(document.querySelectorAll("a")).map((a) => ({ t: (a.innerText || "").trim().slice(0, 80), h: (a as HTMLAnchorElement).href }))).catch(() => [] as { t: string; h: string }[]);
  const policyLink = links.find((l) => POLICY_RE.test(l.t) && l.h.startsWith("http")) ?? links.find((l) => POLICY_RE.test(l.h) && l.h.startsWith("http"));
  const doNotSellLink = links.some((l) => DNS_RE.test(l.t));

  const preTickedBoxes: string[] = await ev(page1, () =>
    Array.from(document.querySelectorAll("input[type=checkbox]:checked")).map((el) => {
      const label = (el.closest("label") as HTMLElement | null)?.innerText || (el.parentElement as HTMLElement | null)?.innerText || (el as HTMLInputElement).name;
      return (label || "").trim().slice(0, 120);
    }).filter((t) => /(newsletter|marketing|offers|ofertas|promo|novedades|terceros|partners|third|consent|acepto|autorizo|publicidad)/i.test(t))
  ).catch(() => []);

  // Sensitive fields on the landing page (matter when session recorders are present)
  const sensitiveFields: string[] = await ev(page1, () => {
    const out = new Set<string>();
    for (const el of Array.from(document.querySelectorAll("input, textarea, select"))) {
      const i = el as HTMLInputElement;
      const k = [i.type, i.name, i.id, i.placeholder, i.autocomplete, i.getAttribute("aria-label")].join(" ").toLowerCase();
      if (i.type === "password") out.add("password");
      if (/cc-|card|tarjeta|cart[aã]o|cvv|cvc/.test(k)) out.add("payment card");
      if (/\b(rut|run|cpf|dni|ssn|passport|pasaporte|cedula|c[ée]dula)\b/.test(k)) out.add("national ID");
      if (/(health|salud|sa[uú]de|diagn|medic|isapre|fonasa|prevision)/.test(k)) out.add("health");
      if (/(birth|nacimiento|nascimento|bday)/.test(k)) out.add("date of birth");
    }
    return Array.from(out);
  }).catch(() => []);

  // Canary leak test: type a fake e-mail into the first visible e-mail field, never submit.
  const leakTest: LeakTestRun = { attempted: false };
  try {
    const field = page1.locator('input[type=email]:visible, input[name*=mail i]:visible, input[id*=mail i]:visible, input[placeholder*=mail i]:visible, input[placeholder*=correo i]:visible').first();
    if (left() > 20000 && await field.count()) {
      const label = await field.evaluate((el: any) => (el as HTMLInputElement).name || (el as HTMLInputElement).id || (el as HTMLInputElement).placeholder || "email").catch(() => "email");
      await field.click({ timeout: 3000 });
      await field.pressSequentially(CANARY, { delay: 15, timeout: 8000 });
      await page1.keyboard.press("Tab");
      await page1.waitForTimeout(3500);
      leakTest.attempted = true; leakTest.field = String(label).slice(0, 40);
    }
  } catch (e: any) { errors.push("leak test: " + e.message.split("\n")[0]); }

  console.log("[pp] pre-accept", Date.now() - (deadline - 42000));
  const { accept, reject, frames } = await findButtons(page1);
  const bannerFound = Boolean(accept) || Boolean(cmp);

  // ---- Pass 2: the same visitor clicks "Accept" ----
  const after = new Map<string, any>();
  let acceptClicked = false;
  if (accept && left() < 8000) errors.push("time budget: skipped the 'Accept' pass");
  if (accept && left() >= 8000) {
    page1.removeAllListeners("request");
    await collect(page1, after, firstParty, thirdParty);
    record(page1, requests, firstParty, () => phase);
    phase = "after-consent";
    try {
      const fr = frames[accept.frameIdx];
      await fr.getByText(accept.text, { exact: true }).first().click({ timeout: 4000 });
      acceptClicked = true;
      await settle(page1, 4000);
    } catch (e: any) { errors.push("accept click failed: " + e.message.split("\n")[0]); }
  }

  console.log("[pp] post-accept", Date.now() - (deadline - 42000));
  const fpRaw: { t: string; s: string }[] = await ev(page1, () => (window as any).__ppfp || []).catch(() => []);
  const fpSeen = new Set<string>();
  const fingerprinting = fpRaw.map((h) => {
    let host = ""; try { host = new URL(h.s).hostname; } catch { /* inline */ }
    return { technique: h.t, script: h.s.slice(0, 200), thirdParty: Boolean(host) && registrableDomain(host) !== firstParty };
  }).filter((h) => { const k = h.technique + "|" + h.script; if (fpSeen.has(k)) return false; fpSeen.add(k); return true; }).slice(0, 30);

  // ---- Privacy policy text ----
  let policyText: string | undefined;
  if (policyLink && left() < 5000) errors.push("time budget: privacy policy not read");
  if (policyLink && left() >= 5000) {
    try {
      const p = await ctx1.newPage();
      await p.goto(policyLink.h, { waitUntil: "domcontentloaded", timeout: cap(20000, 1500) });
      try { await p.waitForLoadState("networkidle", { timeout: cap(8000, 1500) }); } catch { /* keep going */ }
      await p.waitForTimeout(cap(1500, 500));
      policyText = String(await ev(p, () => document.body?.innerText || "", "")).slice(0, 120000);
      await within(p.close(), undefined, 3000);
    } catch (e: any) { errors.push("policy: " + e.message.split("\n")[0]); }
  }
  console.log("[pp] policy-done", Date.now() - (deadline - 42000));
  await within(ctx1.close(), undefined, 4000);

  // ---- Assemble tracker hits, resolve server countries ----
  const toHits = async (m: Map<string, any>, phase: Phase): Promise<TrackerHit[]> =>
    Promise.all(Array.from(m.values()).map(async (e) => ({
      ...e.info, phase, hosts: Array.from(e.hosts) as string[], requests: e.n, sampleUrl: String(e.sample).slice(0, 200),
      serverCountry: await resolveCountry(Array.from(e.hosts)[0] as string),
    })));
  const beforeHits = await toHits(before, "before-consent");
  const beforeKeys = new Set(beforeHits.map((h) => h.owner + "|" + h.category));
  const afterHits = (await toHits(after, "after-consent")).filter((h) => !beforeKeys.has(h.owner + "|" + h.category));

  return {
    url, finalUrl, scannedAt: new Date().toISOString(), title,
    siteCountry: await resolveCountry(new URL(finalUrl).hostname),
    consent: { bannerFound, acceptClicked, acceptText: accept?.text, cmp, hasRejectButton: reject },
    trackers: [...beforeHits, ...afterHits],
    cookiesBeforeConsent: cookies,
    thirdPartyHosts: Array.from(thirdParty).sort(),
    policy: { url: policyLink?.h, text: policyText },
    doNotSellLink, preTickedBoxes, requests, fingerprinting, leakTest, sensitiveFields, screenshot, errors,
  };
}
