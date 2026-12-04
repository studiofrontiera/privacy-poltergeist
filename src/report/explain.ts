// Turns the technical findings into one plain-language story per company:
// who they are, what they got from this visit, when, why the site likely uses them,
// what they typically do with it, whether the privacy policy names them, and how to opt out.
import data from "../data/companies.json" with { type: "json" };
import type { Flow, IdSync, Leak, DataKind } from "../analysis/dataflow.js";

const D = data as any;

export type CompanyStory = {
  owner: string;
  what: string;
  role: string;                 // "Advertising", "Session recording" ...
  country: string;              // full name
  countryCode: string;
  when: "before-consent" | "after-consent";
  requests: number;
  received: { kind: DataKind; text: string }[];
  why: string;                  // why a site usually adds this company
  uses: string;                 // what this kind of data is typically used for
  acrossSites: boolean;         // can recognise you on other sites
  syncedWith: string[];         // ad companies your ID was passed to/from
  formLeak?: { how: string };   // typed e-mail reached them before submit
  policyMentions: "named" | "generic" | "not-found" | "no-policy";
  optOut: string | null;
  extraOptOut?: string | null;
  sensitivity: number;          // for sorting, higher = more personal
  oneLine: string;              // the sentence a normal person reads first
};

const WEIGHT: Partial<Record<DataKind, number>> = { email: 50, phone: 50, "email-hash": 40, "phone-hash": 40, "session-replay": 30, location: 20, "search-query": 12, "persistent-id": 10, "click-id": 8, "page-url": 6, "page-title": 4, referrer: 3, device: 2, "ip-address": 1 };

const ALIASES: Record<string, string[]> = {
  "Meta": ["meta", "facebook", "instagram"], "Google": ["google", "doubleclick", "youtube"], "TikTok (ByteDance)": ["tiktok", "bytedance"],
  "LinkedIn (Microsoft)": ["linkedin"], "Microsoft": ["microsoft", "clarity", "bing"], "Xandr (Microsoft)": ["xandr", "appnexus"], "X Corp": ["twitter", " x corp"],
  "Smartlook (Cisco)": ["smartlook"], "Twilio Segment": ["segment"], "Wingify (VWO)": ["vwo", "wingify"], "Yandex Metrica": ["yandex"],
};

export function policyMention(owner: string, policyText: string | undefined, genericRecipients: boolean): CompanyStory["policyMentions"] {
  if (!policyText || policyText.trim().length < 200) return "no-policy";
  const t = policyText.toLowerCase();
  const names = ALIASES[owner] ?? [owner.toLowerCase().replace(/\s*\(.*\)/, "")];
  if (names.some((n) => t.includes(n.trim()))) return "named";
  return genericRecipients ? "generic" : "not-found";
}

export function explainCompanies(input: { flows: Flow[]; idSyncs: IdSync[]; leaks: Leak[]; policyText?: string; genericRecipients: boolean }): CompanyStory[] {
  const out: CompanyStory[] = [];
  for (const f of input.flows) {
    const c = D.companies[f.owner] ?? {};
    const cat = D.categories[f.category] ?? D.categories.analytics;
    const received = f.data.map((k) => ({ kind: k, text: D.data[k] ?? k }));
    const syncedWith = [...new Set(input.idSyncs.filter((s) => s.from === f.owner || s.to === f.owner).map((s) => (s.from === f.owner ? s.to : s.from)))].filter((x) => !x.startsWith("this site"));
    const leak = input.leaks.find((l) => l.owner === f.owner);
    const sensitivity = f.data.reduce((s, k) => s + (WEIGHT[k] ?? 1), 0) + (leak ? 60 : 0) + (f.phase === "before-consent" ? 5 : 0) + syncedWith.length * 3;
    const top = leak ? "the e-mail you typed into a form"
      : f.data.includes("email") ? "your e-mail address"
      : f.data.includes("email-hash") || f.data.includes("phone-hash") ? "a scrambled form of your contact details"
      : f.data.includes("session-replay") ? "a recording of your clicks and scrolling"
      : f.data.includes("persistent-id") ? "a tracking ID that recognises your browser next time"
      : f.data.includes("page-url") ? "which page you are looking at"
      : "your IP address and device details";
    const whenTxt = leak ? "before you pressed send" : f.phase === "before-consent" ? "as soon as the page opened, before any cookie choice" : "after the cookie banner was accepted";
    out.push({
      owner: f.owner,
      what: c.what ?? `${f.owner}.`,
      role: cat.label,
      countryCode: f.country,
      country: D.countries[f.country] ?? f.country,
      when: f.phase,
      requests: f.requests,
      received,
      why: cat.why,
      uses: cat.uses,
      acrossSites: Boolean(c.acrossSites),
      syncedWith,
      formLeak: leak ? { how: leak.how } : undefined,
      policyMentions: policyMention(f.owner, input.policyText, input.genericRecipients),
      optOut: c.optOut ?? null,
      extraOptOut: c.extraOptOut ?? null,
      sensitivity,
      oneLine: `${f.owner} got ${top}, ${whenTxt}.`,
    });
  }
  return out.sort((a, b) => b.sensitivity - a.sensitivity);
}

/** The 5-second summary at the top of the report. */
export function plainSummary(stories: CompanyStory[], consentBanner: boolean, fingerprint: { technique: string; thirdParty: boolean }[] = []) {
  const before = stories.filter((s) => s.when === "before-consent");
  const countries = [...new Set(stories.map((s) => s.country))];
  const recognise = stories.filter((s) => s.acrossSites).length;
  const contact = stories.filter((s) => s.formLeak || s.received.some((r) => ["email", "phone", "email-hash", "phone-hash"].includes(r.kind)));
  const lines: string[] = [];
  if (!stories.length && !fingerprint.length) return { title: "No outside companies received data from this visit.", lines };
  lines.push(`${stories.length} outside compan${stories.length === 1 ? "y" : "ies"} received data from your visit, in ${countries.length} countr${countries.length === 1 ? "y" : "ies"} (${countries.slice(0, 4).join(", ")}${countries.length > 4 ? "…" : ""}).`);
  if (before.length) lines.push(consentBanner ? `${before.length} of them got it before you could answer the cookie banner.` : `The site shows no cookie banner, so you were never asked.`);
  if (recognise) lines.push(`${recognise} of them run on many other websites too, so they can recognise your browser from site to site.`);
  if (contact.length) lines.push(`${contact.map((s) => s.owner).join(", ")} received your contact details in some form.`);
  const fpKinds = [...new Set(fingerprint.map((f) => ({ canvas: "canvas drawing", webgl: "graphics card", audio: "audio chip", fonts: "installed fonts" } as Record<string, string>)[f.technique] ?? f.technique))];
  if (fpKinds.length) lines.push(`${fingerprint.some((f) => !f.thirdParty) ? "The site's own code" : "A script on the page"} reads your device's "fingerprint" (${fpKinds.join(", ")}). That can recognise your browser even after you delete cookies.`);
  return { title: `${stories.length} companies know you were here`, lines };
}
