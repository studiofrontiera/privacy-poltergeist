import type { Browser, BrowserContext, Page } from "playwright-core";
import { promises as dns } from "node:dns";
import geoip from "geoip-lite";
import { matchTracker, isConsentManager, registrableDomain, type TrackerInfo } from "./domains.js";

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

async function settle(page: Page, ms = 4000) {
  try { await page.waitForLoadState("networkidle", { timeout: 12000 }); } catch { /* busy sites never idle */ }
  await page.mouse.wheel(0, 1500).catch(() => {});
  await page.waitForTimeout(ms);
}

async function findButtons(page: Page) {
  // Search main document and iframes (many CMPs render in iframes).
  const frames = page.frames();
  let accept: { frameIdx: number; text: string } | null = null;
  let reject = false;
  for (let i = 0; i < frames.length; i++) {
    const texts: string[] = await frames[i].evaluate(() =>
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
    const [ip] = await dns.resolve4(host);
    return geoip.lookup(ip)?.country || undefined;
  } catch { return undefined; }
}

export async function scanSite(browser: Browser, inputUrl: string, opts: { screenshot?: boolean } = {}): Promise<RawScan> {
  const url = /^https?:\/\//.test(inputUrl) ? inputUrl : "https://" + inputUrl;
  const errors: string[] = [];
  const firstParty = registrableDomain(new URL(url).hostname);
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

  // ---- Pass 1: a first-time visitor who has NOT consented ----
  const ctx1: BrowserContext = await browser.newContext({ userAgent: ua, viewport: { width: 1280, height: 800 }, locale: "en-US", ignoreHTTPSErrors: Boolean(process.env.PP_IGNORE_TLS) });
  const before = new Map<string, any>();
  const thirdParty = new Set<string>();
  const page1 = await ctx1.newPage();
  await collect(page1, before, firstParty, thirdParty);
  let cmp: string | undefined;
  page1.on("request", (r) => { if (!cmp && isConsentManager(r.url())) cmp = new URL(r.url()).hostname; });
  try { await page1.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 }); } catch (e: any) { errors.push("load: " + e.message.split("\n")[0]); }
  await settle(page1);
  const finalUrl = page1.url();
  const title = await page1.title().catch(() => "");
  const screenshot = opts.screenshot ? (await page1.screenshot({ type: "jpeg", quality: 55 }).catch(() => null))?.toString("base64") : undefined;

  const cookies = (await ctx1.cookies()).map((c) => ({ name: c.name, domain: c.domain, thirdParty: registrableDomain(c.domain.replace(/^\./, "")) !== firstParty }));

  const links = await page1.evaluate(() => Array.from(document.querySelectorAll("a")).map((a) => ({ t: (a.innerText || "").trim().slice(0, 80), h: (a as HTMLAnchorElement).href }))).catch(() => [] as { t: string; h: string }[]);
  const policyLink = links.find((l) => POLICY_RE.test(l.t) && l.h.startsWith("http")) ?? links.find((l) => POLICY_RE.test(l.h) && l.h.startsWith("http"));
  const doNotSellLink = links.some((l) => DNS_RE.test(l.t));

  const preTickedBoxes: string[] = await page1.evaluate(() =>
    Array.from(document.querySelectorAll("input[type=checkbox]:checked")).map((el) => {
      const label = (el.closest("label") as HTMLElement | null)?.innerText || (el.parentElement as HTMLElement | null)?.innerText || (el as HTMLInputElement).name;
      return (label || "").trim().slice(0, 120);
    }).filter((t) => /(newsletter|marketing|offers|ofertas|promo|novedades|terceros|partners|third|consent|acepto|autorizo|publicidad)/i.test(t))
  ).catch(() => []);

  const { accept, reject, frames } = await findButtons(page1);
  const bannerFound = Boolean(accept) || Boolean(cmp);

  // ---- Pass 2: the same visitor clicks "Accept" ----
  const after = new Map<string, any>();
  let acceptClicked = false;
  if (accept) {
    page1.removeAllListeners("request");
    await collect(page1, after, firstParty, thirdParty);
    try {
      const fr = frames[accept.frameIdx];
      await fr.getByText(accept.text, { exact: true }).first().click({ timeout: 4000 });
      acceptClicked = true;
      await settle(page1, 5000);
    } catch (e: any) { errors.push("accept click failed: " + e.message.split("\n")[0]); }
  }

  // ---- Privacy policy text ----
  let policyText: string | undefined;
  if (policyLink) {
    try {
      const p = await ctx1.newPage();
      await p.goto(policyLink.h, { waitUntil: "domcontentloaded", timeout: 25000 });
      await p.waitForTimeout(1500);
      policyText = (await p.evaluate(() => document.body?.innerText || "")).slice(0, 120000);
      await p.close();
    } catch (e: any) { errors.push("policy: " + e.message.split("\n")[0]); }
  }
  await ctx1.close();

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
    doNotSellLink, preTickedBoxes, screenshot, errors,
  };
}
