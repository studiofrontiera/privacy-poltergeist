import type { RawScan, TrackerHit } from "../scanner/scan.js";
import { analyzePolicy, type PolicyClaims } from "../policy/analyze.js";
import lawsData from "../data/laws.json" with { type: "json" };

export type LawId = "GDPR" | "CCPA" | "LGPD" | "CL21719";
export type Severity = "critical" | "high" | "medium" | "low";

export type Ghost = {
  id: string;
  kind: "lurker" | "watcher" | "wanderer" | "phantom" | "liar" | "mimic" | "silence" | "gatekeeper";
  ghostName: string;      // spooky name shown in UI
  title: string;          // plain-language title
  severity: Severity;
  who?: string;           // company involved
  detail: string;         // what we saw
  evidence: string[];     // urls, quotes
  laws: { law: LawId; ref: string }[];
  fix: string;
};

export type Report = {
  site: { url: string; finalUrl: string; title: string; scannedAt: string; serverCountry?: string };
  score: number;                 // 0..100, 100 = no ghosts
  grade: "A" | "B" | "C" | "D" | "F";
  headline: string;
  counts: { trackers: number; beforeConsent: number; countries: string[]; companies: number; thirdPartyHosts: number; cookiesBeforeConsent: number };
  consent: RawScan["consent"];
  trackers: TrackerHit[];
  policy: PolicyClaims & { url?: string };
  ghosts: Ghost[];
  laws: LawId[];
  errors: string[];
};

const LAWS = (lawsData as any).laws;
const EU = new Set(LAWS.GDPR.adequate.filter((c: string) => c.length === 2));
const ref = (law: LawId, key: string) => ({ law, ref: LAWS[law].articles[key] ?? LAWS[law].name });
const W: Record<Severity, number> = { critical: 18, high: 10, medium: 5, low: 2 };
const SENSITIVE_RECORDING = new Set(["session-recording"]);
const AD = new Set(["advertising", "social"]);

export function buildReport(raw: RawScan, laws: LawId[] = ["GDPR", "CCPA", "LGPD", "CL21719"]): Report {
  const policy = analyzePolicy(raw.policy.text);
  const ghosts: Ghost[] = [];
  const pick = (refs: { law: LawId; ref: string }[]) => refs.filter((r) => laws.includes(r.law));
  const pre = raw.trackers.filter((t) => t.phase === "before-consent");
  const consentLaws = pick([ref("GDPR", "preConsent"), ref("LGPD", "preConsent"), ref("CL21719", "preConsent")]);

  // 1. Lurkers & Watchers: tracking before any consent
  for (const t of pre) {
    const rec = SENSITIVE_RECORDING.has(t.category);
    if (!["advertising", "social", "analytics", "session-recording", "marketing", "ab-testing", "tag-manager"].includes(t.category)) continue;
    if (t.category === "tag-manager") continue; // a tag manager alone is plumbing; what it fires is counted separately
    ghosts.push({
      id: `pre-${t.domain}`,
      kind: rec ? "watcher" : "lurker",
      ghostName: rec ? "The Watcher" : "The Lurker",
      title: rec ? `${t.owner} records your session before you consent` : `${t.owner} tracks you before you click "Accept"`,
      severity: rec || AD.has(t.category) ? "critical" : "high",
      who: t.owner,
      detail: `${t.requests} request(s) to ${t.hosts.join(", ")} (${t.category}) fired on first page load${raw.consent.bannerFound ? ", while the consent banner was still unanswered" : ", and the site shows no consent banner at all"}.`,
      evidence: [t.sampleUrl],
      laws: consentLaws,
      fix: raw.consent.bannerFound
        ? `Block the ${t.owner} tag until consent: load it through your consent manager (category "${t.category}") or Google Consent Mode v2 with default "denied".`
        : `Add a consent banner with equal "Accept" and "Reject" buttons and load ${t.owner} only after "Accept".`,
    });
  }

  // 2. Gatekeeper: no banner while trackers exist / no reject button
  if (raw.trackers.length && !raw.consent.bannerFound) {
    ghosts.push({ id: "no-banner", kind: "gatekeeper", ghostName: "The Absent Gatekeeper", title: "No consent banner, but tracking is on", severity: "high",
      detail: `We found ${raw.trackers.length} tracking compan${raw.trackers.length === 1 ? "y" : "ies"} and no way to say yes or no.`, evidence: [], laws: consentLaws,
      fix: "Install a consent manager (open source: Klaro, CookieConsent by orestbida) and gate every non-essential script behind it." });
  } else if (raw.consent.bannerFound && !raw.consent.hasRejectButton) {
    ghosts.push({ id: "no-reject", kind: "gatekeeper", ghostName: "The One-Way Door", title: "Banner has \"Accept\" but no visible \"Reject\"", severity: "medium",
      detail: `First layer shows "${raw.consent.acceptText ?? "Accept"}" without an equally visible refusal option.`, evidence: [], laws: consentLaws,
      fix: "Put \"Reject all\" on the first layer with the same size and colour as \"Accept all\"." });
  }

  // 3. Phantoms: recipients the policy never names
  if (policy.found) {
    const owners = Array.from(new Set(raw.trackers.map((t) => t.owner)));
    const undisclosed = owners.filter((o) => !policy.mentionedOwners.includes(o) && !policy.mentionedOwners.some((m) => o.includes(m) || m.includes(o.split(" ")[0])));
    for (const o of undisclosed) {
      const t = raw.trackers.find((x) => x.owner === o)!;
      ghosts.push({ id: `phantom-${t.domain}`, kind: "phantom", ghostName: "The Phantom Recipient", title: `Your data goes to ${o}, but the policy never mentions them`, severity: AD.has(t.category) || SENSITIVE_RECORDING.has(t.category) ? "high" : "medium",
        who: o, detail: `${o} (${t.category}) receives requests from this site; the privacy policy does not name it.`, evidence: [t.sampleUrl, raw.policy.url ?? ""].filter(Boolean),
        laws: pick([ref("GDPR", "policy"), ref("LGPD", "policy"), ref("CL21719", "policy"), ref("CCPA", "policy")]),
        fix: `List ${o} in the policy with purpose ("${t.category}"), data shared and its country (${t.country}).` });
    }
  }

  // 4. Wanderers: data leaving the region without a transfer clause
  const abroad = raw.trackers.filter((t) => !EU.has(t.country) && t.country !== "CL");
  const countries = Array.from(new Set(raw.trackers.map((t) => t.country)));
  if (abroad.length && (!policy.found || !policy.mentionsInternationalTransfer)) {
    const list = Array.from(new Set(abroad.map((t) => `${t.owner} (${t.country})`))).slice(0, 8);
    ghosts.push({ id: "transfer", kind: "wanderer", ghostName: "The Wanderer", title: `Data travels to ${Array.from(new Set(abroad.map((t) => t.country))).join(", ")} with no international-transfer notice`, severity: "high",
      detail: `Recipients outside the visitor's region: ${list.join(", ")}. The policy ${policy.found ? "has no international-transfer section" : "could not be found"}.`, evidence: [],
      laws: pick([ref("GDPR", "transfer"), ref("LGPD", "transfer"), ref("CL21719", "transfer")]),
      fix: "Add a transfer section: which countries, which safeguards (adequacy decision, standard contractual clauses, EU-US Data Privacy Framework), and how to get a copy." });
  }

  // 5. Liars: the policy promises the opposite of what we observed
  const adTrackers = raw.trackers.filter((t) => AD.has(t.category));
  if (policy.claimsNoSale && adTrackers.length) {
    ghosts.push({ id: "liar-sale", kind: "liar", ghostName: "The Liar", title: "Policy says \"we don't sell your data\", yet ad networks receive it", severity: "critical",
      detail: `Advertising trackers present: ${Array.from(new Set(adTrackers.map((t) => t.owner))).join(", ")}. Under CCPA, sharing for cross-context behavioural advertising counts as "sharing" and needs an opt-out.`,
      evidence: [policy.evidence.noSale ?? ""].filter(Boolean), laws: pick([ref("CCPA", "optOut"), ref("GDPR", "policy")]),
      fix: "Either remove ad pixels or rewrite the promise and add a \"Do Not Sell or Share My Personal Information\" link that honours Global Privacy Control." });
  }
  if (policy.claimsNoSharing && raw.trackers.length) {
    ghosts.push({ id: "liar-share", kind: "liar", ghostName: "The Liar", title: "Policy says \"we don't share with third parties\", but third parties get your data", severity: "critical",
      detail: `${new Set(raw.trackers.map((t) => t.owner)).size} third-party compan(ies) receive data from your visit.`, evidence: [policy.evidence.noShare ?? ""].filter(Boolean),
      laws: pick([ref("GDPR", "policy"), ref("LGPD", "policy"), ref("CL21719", "policy")]), fix: "Make the policy match reality: name each recipient and purpose." });
  }
  if (policy.claimsEssentialOnly && raw.trackers.some((t) => t.category !== "monitoring")) {
    ghosts.push({ id: "liar-essential", kind: "liar", ghostName: "The Liar", title: "Policy claims \"only essential cookies\"; we found tracking cookies", severity: "critical",
      detail: `Non-essential categories seen: ${Array.from(new Set(raw.trackers.map((t) => t.category))).join(", ")}.`, evidence: [policy.evidence.essentialOnly ?? ""].filter(Boolean),
      laws: consentLaws, fix: "Remove non-essential scripts or update the cookie policy and gate them behind consent." });
  }
  if (policy.claimsLocalStorageOnly && abroad.length) {
    ghosts.push({ id: "liar-local", kind: "liar", ghostName: "The Liar", title: `Policy says data stays local ("${policy.claimsLocalStorageOnly}"), but it leaves the country`, severity: "critical",
      detail: `Recipients abroad: ${Array.from(new Set(abroad.map((t) => `${t.owner} (${t.country})`))).join(", ")}.`, evidence: [policy.evidence.localOnly ?? ""].filter(Boolean),
      laws: pick([ref("GDPR", "transfer"), ref("LGPD", "transfer"), ref("CL21719", "transfer")]), fix: "Correct the storage statement and document the transfers." });
  }

  // 6. Mimics: pre-ticked consent boxes
  for (const label of raw.preTickedBoxes) {
    ghosts.push({ id: `mimic-${label.slice(0, 20)}`, kind: "mimic", ghostName: "The Mimic", title: "A consent box is ticked for you", severity: "high",
      detail: `Pre-checked: "${label}". Silence or a pre-ticked box is not consent.`, evidence: [], laws: consentLaws, fix: "Leave every marketing/consent checkbox unticked by default." });
  }

  // 7. Silence: missing policy / rights / CCPA link
  if (!policy.found) {
    ghosts.push({ id: "no-policy", kind: "silence", ghostName: "The Silence", title: "No readable privacy policy found", severity: "high",
      detail: raw.policy.url ? `Link found (${raw.policy.url}) but the page had too little text to be a policy.` : "No link to a privacy policy on the home page.", evidence: [],
      laws: pick([ref("GDPR", "policy"), ref("LGPD", "policy"), ref("CL21719", "policy"), ref("CCPA", "policy")]), fix: "Publish a privacy policy linked from every page footer." });
  } else {
    const missing = Object.entries(policy.rights).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length >= 2) ghosts.push({ id: "rights", kind: "silence", ghostName: "The Silence", title: `Policy doesn't explain your rights: ${missing.join(", ")}`, severity: "medium",
      detail: "People must be told how to access, correct, delete, port and object to their data, and where to complain.", evidence: [raw.policy.url ?? ""],
      laws: pick([ref("GDPR", "rights"), ref("LGPD", "rights"), ref("CL21719", "rights")]), fix: "Add a rights section with a contact email and the authority to complain to." });
    if (!policy.hasContact) ghosts.push({ id: "contact", kind: "silence", ghostName: "The Silence", title: "No privacy contact (email or DPO)", severity: "medium", detail: "The policy gives no way to reach whoever is responsible for the data.", evidence: [],
      laws: pick([ref("GDPR", "policy"), ref("CL21719", "policy"), ref("LGPD", "policy")]), fix: "Publish a privacy contact email and, where required, a DPO." });
  }
  if (laws.includes("CCPA") && adTrackers.length && !raw.doNotSellLink) {
    ghosts.push({ id: "ccpa-link", kind: "silence", ghostName: "The Silence", title: "Ad tracking but no \"Do Not Sell or Share\" link", severity: "medium",
      detail: "Californian visitors must be able to opt out of sale/sharing for ads.", evidence: [], laws: pick([ref("CCPA", "optOut"), ref("CCPA", "gpc")]),
      fix: "Add the footer link and honour the Global Privacy Control browser signal." });
  }

  const order: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  ghosts.sort((a, b) => order[a.severity] - order[b.severity]);
  const penalty = ghosts.reduce((s, g) => s + W[g.severity], 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 55 ? "C" : score >= 35 ? "D" : "F";
  const companies = new Set(raw.trackers.map((t) => t.owner)).size;
  const preCompanies = new Set(pre.map((t) => t.owner)).size;
  const headline = raw.trackers.length === 0
    ? "No tracking ghosts found. This house is clean."
    : `${companies} compan${companies === 1 ? "y" : "ies"} haunt this site, ${preCompanies} before you said yes.`;

  return {
    site: { url: raw.url, finalUrl: raw.finalUrl, title: raw.title, scannedAt: raw.scannedAt, serverCountry: raw.siteCountry },
    score, grade, headline,
    counts: { trackers: raw.trackers.length, beforeConsent: pre.length, countries, companies, thirdPartyHosts: raw.thirdPartyHosts.length, cookiesBeforeConsent: raw.cookiesBeforeConsent.length },
    consent: raw.consent, trackers: raw.trackers, policy: { ...policy, url: raw.policy.url }, ghosts, laws, errors: raw.errors,
  };
}
