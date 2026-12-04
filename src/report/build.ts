import type { RawScan, TrackerHit } from "../scanner/scan.js";
import { analyzePolicy, type PolicyClaims } from "../policy/analyze.js";
import lawsData from "../data/laws.json" with { type: "json" };
import { explainCompanies, plainSummary, type CompanyStory } from "./explain.js";
import { analyzeFlows, findLeaks, type Flow, type IdSync, type Leak } from "../analysis/dataflow.js";

export type LawId = "GDPR" | "CCPA" | "LGPD" | "CL21719";
export type Severity = "critical" | "high" | "medium" | "low";

export type Ghost = {
  id: string;
  kind: "lurker" | "watcher" | "wanderer" | "phantom" | "liar" | "mimic" | "silence" | "gatekeeper" | "possessor" | "whisperer" | "shapeshifter" | "listener";
  ghostName: string;      // spooky name shown in UI
  title: string;          // plain-language title
  severity: Severity;
  who?: string;           // company involved
  detail: string;         // what we saw
  evidence: string[];     // urls, quotes
  laws: { law: LawId; ref: string }[];
  fix: string;
  code?: string;          // optional snippet for site owners
  status?: string;        // neutral label shown to users
  siteMayArgue?: string;  // the legitimate explanation the site may have
  notVerified?: string;   // what an outside scan cannot see
};

export type Report = {
  site: { url: string; finalUrl: string; title: string; scannedAt: string; serverCountry?: string };
  score: number;                 // 0..100, 100 = no ghosts
  grade: "A" | "B" | "C" | "D" | "F";
  headline: string;
  counts: { personalDataTypes: number; trackers: number; beforeConsent: number; countries: string[]; companies: number; thirdPartyHosts: number; cookiesBeforeConsent: number };
  consent: RawScan["consent"];
  trackers: TrackerHit[];
  policy: PolicyClaims & { url?: string };
  ghosts: Ghost[];
  flows: Flow[];
  stories: CompanyStory[];
  summary: { title: string; lines: string[] };
  idSyncs: IdSync[];
  fingerprinting: NonNullable<RawScan["fingerprinting"]>;
  permissions: { kind: string; script: string; thirdParty: boolean }[];
  leakTest: { attempted: boolean; field?: string; leaks: Leak[] };
  sensitiveFields: string[];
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
      title: rec ? `${t.owner} session recording starts before the cookie choice` : `${t.owner} receives data before the cookie choice`,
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
    ghosts.push({ id: "no-banner", kind: "gatekeeper", ghostName: "The Absent Gatekeeper", title: "Tracking runs and no cookie choice is offered", severity: "high",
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
      ghosts.push({ id: `phantom-${t.domain}`, kind: "phantom", ghostName: "The Phantom Recipient", title: policy.genericRecipients ? `${o} is covered only as "${policy.genericRecipients}" in the policy` : `${o} is not named in the privacy policy`, severity: policy.genericRecipients ? "low" : AD.has(t.category) || SENSITIVE_RECORDING.has(t.category) ? "high" : "medium",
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
    ghosts.push({ id: "transfer", kind: "wanderer", ghostName: "The Wanderer", title: `Data goes to ${Array.from(new Set(abroad.map((t) => t.country))).join(", ")}; the policy has no international-transfer section`, severity: "high",
      detail: `Recipients outside the visitor's region: ${list.join(", ")}. The policy ${policy.found ? "has no international-transfer section" : "could not be found"}.`, evidence: [],
      laws: pick([ref("GDPR", "transfer"), ref("LGPD", "transfer"), ref("CL21719", "transfer")]),
      fix: "Add a transfer section: which countries, which safeguards (adequacy decision, standard contractual clauses, EU-US Data Privacy Framework), and how to get a copy." });
  }

  // 5. Liars: the policy promises the opposite of what we observed
  const adTrackers = raw.trackers.filter((t) => AD.has(t.category));
  if (policy.claimsNoSale && adTrackers.length) {
    ghosts.push({ id: "liar-sale", kind: "liar", ghostName: "The Contradiction", title: "Policy says \"we don't sell your data\"; ad networks receive visit data", severity: "critical",
      detail: `Advertising trackers present: ${Array.from(new Set(adTrackers.map((t) => t.owner))).join(", ")}. Under CCPA, sharing for cross-context behavioural advertising counts as "sharing" and needs an opt-out.`,
      evidence: [policy.evidence.noSale ?? ""].filter(Boolean), laws: pick([ref("CCPA", "optOut"), ref("GDPR", "policy"), ref("LGPD", "policy"), ref("CL21719", "policy")]),
      fix: "Either remove ad pixels or rewrite the promise and add a \"Do Not Sell or Share My Personal Information\" link that honours Global Privacy Control." });
  }
  if (policy.claimsNoSharing && raw.trackers.length) {
    ghosts.push({ id: "liar-share", kind: "liar", ghostName: "The Contradiction", title: "Policy says \"we don't share with third parties\"; third parties receive visit data", severity: "critical",
      detail: `${new Set(raw.trackers.map((t) => t.owner)).size} third-party compan(ies) receive data from your visit.`, evidence: [policy.evidence.noShare ?? ""].filter(Boolean),
      laws: pick([ref("GDPR", "policy"), ref("LGPD", "policy"), ref("CL21719", "policy")]), fix: "Make the policy match reality: name each recipient and purpose." });
  }
  if (policy.claimsEssentialOnly && raw.trackers.some((t) => t.category !== "monitoring")) {
    ghosts.push({ id: "liar-essential", kind: "liar", ghostName: "The Contradiction", title: "Policy says \"only essential cookies\"; analytics or ad tags are present", severity: "critical",
      detail: `Non-essential categories seen: ${Array.from(new Set(raw.trackers.map((t) => t.category))).join(", ")}.`, evidence: [policy.evidence.essentialOnly ?? ""].filter(Boolean),
      laws: consentLaws, fix: "Remove non-essential scripts or update the cookie policy and gate them behind consent." });
  }
  if (policy.claimsLocalStorageOnly && abroad.length) {
    ghosts.push({ id: "liar-local", kind: "liar", ghostName: "The Contradiction", title: `Policy says data stays local ("${policy.claimsLocalStorageOnly}"); recipients are abroad`, severity: "critical",
      detail: `Recipients abroad: ${Array.from(new Set(abroad.map((t) => `${t.owner} (${t.country})`))).join(", ")}.`, evidence: [policy.evidence.localOnly ?? ""].filter(Boolean),
      laws: pick([ref("GDPR", "transfer"), ref("LGPD", "transfer"), ref("CL21719", "transfer")]), fix: "Correct the storage statement and document the transfers." });
  }

  // 6. Mimics: pre-ticked consent boxes
  for (const label of raw.preTickedBoxes) {
    ghosts.push({ id: `mimic-${label.slice(0, 20)}`, kind: "mimic", ghostName: "The Mimic", title: "A marketing consent box is pre-ticked", severity: "high",
      detail: `Pre-checked: "${label}". Silence or a pre-ticked box is not consent.`, evidence: [], laws: consentLaws, fix: "Leave every marketing/consent checkbox unticked by default." });
  }

  // 7. Silence: missing policy / rights / CCPA link
  if (!policy.found) {
    ghosts.push({ id: "no-policy", kind: "silence", ghostName: "The Silence", title: "No privacy policy found from the home page", severity: "high",
      detail: raw.policy.url ? `Link found (${raw.policy.url}) but the page had too little text to be a policy.` : "No link to a privacy policy on the home page.", evidence: [],
      laws: pick([ref("GDPR", "policy"), ref("LGPD", "policy"), ref("CL21719", "policy"), ref("CCPA", "policy")]), fix: "Publish a privacy policy linked from every page footer." });
  } else {
    const missing = Object.entries(policy.rights).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length >= 2) ghosts.push({ id: "rights", kind: "silence", ghostName: "The Silence", title: `Policy page does not describe these rights: ${missing.join(", ")}`, severity: "medium",
      detail: "People must be told how to access, correct, delete, port and object to their data, and where to complain.", evidence: [raw.policy.url ?? ""],
      laws: pick([ref("GDPR", "rights"), ref("LGPD", "rights"), ref("CL21719", "rights")]), fix: "Add a rights section with a contact email and the authority to complain to." });
    if (!policy.hasContact) ghosts.push({ id: "contact", kind: "silence", ghostName: "The Silence", title: "No privacy contact found in the policy", severity: "medium", detail: "The policy gives no way to reach whoever is responsible for the data.", evidence: [],
      laws: pick([ref("GDPR", "policy"), ref("CL21719", "policy"), ref("LGPD", "policy")]), fix: "Publish a privacy contact email and, where required, a DPO." });
  }
  if (laws.includes("CCPA") && adTrackers.length && !raw.doNotSellLink) {
    ghosts.push({ id: "ccpa-link", kind: "silence", ghostName: "The Silence", title: "Ad tags present; no \"Do Not Sell or Share\" link found", severity: "medium",
      detail: "Californian visitors must be able to opt out of sale/sharing for ads.", evidence: [], laws: pick([ref("CCPA", "optOut"), ref("CCPA", "gpc")]),
      fix: "Add the footer link and honour the Global Privacy Control browser signal." });
  }


  // 8. Data flows: what each company actually receives
  const siteHost = (() => { try { return new URL(raw.finalUrl || raw.url).hostname; } catch { return ""; } })();
  const { flows, idSyncs } = analyzeFlows(raw.requests ?? [], { siteHost, title: raw.title });
  const leaks = raw.leakTest?.attempted ? findLeaks(raw.requests ?? [], siteHost) : [];
  const fp = (raw.fingerprinting ?? []).filter((h) => !h.technique.startsWith("perm:"));
  const perms = (raw.fingerprinting ?? []).filter((h) => h.technique.startsWith("perm:"));
  const sensitive = raw.sensitiveFields ?? [];

  // 8a. Possessor: the e-mail typed into a form reaches a third party before submit
  for (const l of leaks) {
    ghosts.push({ id: `leak-${l.owner}-${l.how}`, kind: "possessor", ghostName: "The Possessor", severity: "critical", who: l.owner,
      title: `${l.owner} receives the e-mail typed into a form before it is sent`,
      detail: `We typed a test address into the "${raw.leakTest?.field ?? "email"}" field and never submitted the form. ${l.owner} (${l.host}) received it as ${l.how}${l.phase === "before-consent" ? ", before any cookie consent" : ""}. Hashing is pseudonymisation, not anonymisation: platforms use such hashes to match accounts.`,
      evidence: [l.sample], laws: pick([ref("GDPR", "minimisation"), ref("GDPR", "sharing"), ref("CCPA", "sharing"), ref("LGPD", "sharing"), ref("CL21719", "sharing")]),
      fix: `Turn off automatic form/"advanced matching" capture in ${l.owner}'s tag and send customer data only after an explicit, consented action.`,
      code: l.owner === "Meta" ? "fbq('set', 'autoConfig', false, 'PIXEL_ID'); // before fbq('init', ...)\n// Events Manager > Settings > Automatic advanced matching: Off"
        : l.owner === "Google" ? "// Google tag settings > Data collection > User-provided data capabilities:\n// turn off \"Automatically detect user-provided data\" or gate it behind consent (ad_user_data: 'denied')"
        : l.owner.startsWith("TikTok") ? "// TikTok Events Manager > Settings > Automatic Advanced Matching: Off\nttq.instance('PIXEL_ID').identify() // call only after consent"
        : "// Disable automatic form capture in the vendor dashboard and mask inputs: <input data-private ...>" });
  }

  // 8b. Plain e-mail / phone sent to a tracker without any typing (e.g. logged-in data layer)
  for (const f of flows) {
    const hit = f.examples.find((e) => e.kind === "email" || e.kind === "phone");
    if (hit && !leaks.some((l) => l.owner === f.owner)) {
      ghosts.push({ id: `pii-${f.owner}`, kind: "possessor", ghostName: "The Possessor", severity: "critical", who: f.owner,
        title: `${f.owner} receives ${hit.kind === "email" ? "an e-mail address" : "a phone number"} in plain text`,
        detail: `Parameter "${hit.param}" in requests to ${f.owner} carries contact data.`, evidence: [],
        laws: pick([ref("GDPR", "minimisation"), ref("GDPR", "security"), ref("LGPD", "security"), ref("CL21719", "security"), ref("CCPA", "minimisation")]),
        fix: "Never put contact data in tracking URLs. Remove it from the data layer or send it server-side, hashed, only with consent." });
    }
  }

  // 8c. Whisperer: your ID is passed between ad companies (cookie syncing)
  if (idSyncs.length) {
    const pairs = idSyncs.slice(0, 6).map((s) => `${s.from} → ${s.to}`);
    ghosts.push({ id: "id-sync", kind: "whisperer", ghostName: "The Whisperer", severity: idSyncs.length >= 3 ? "critical" : "high",
      title: `Tracking IDs are synced between ${new Set(idSyncs.flatMap((s) => [s.from, s.to]).filter((x) => !x.startsWith("this site"))).size} companies`,
      detail: `Cookie-syncing calls link the ID one company gave you to another company's ID, so they can merge profiles: ${pairs.join(", ")}${idSyncs.length > 6 ? ` and ${idSyncs.length - 6} more` : ""}.`,
      evidence: idSyncs.slice(0, 2).map((s) => s.sample),
      laws: pick([ref("GDPR", "sharing"), ref("CCPA", "sharing"), ref("LGPD", "sharing"), ref("CL21719", "sharing")]),
      fix: "List every ad partner in the consent banner and policy, block header-bidding user syncs until consent, and honour GPC/opt-out by disabling syncs.",
      code: "pbjs.setConfig({ userSync: { syncEnabled: false } }); // Prebid.js until consent\n// or: consentManagement: { gdpr: { cmpApi: 'iab' } }" });
  }

  // 8d. Shapeshifter: browser fingerprinting
  const fpThird = fp.filter((h) => h.thirdParty);
  if (fp.length) {
    const tech = Array.from(new Set(fp.map((h) => h.technique)));
    const scripts = Array.from(new Set(fp.map((h) => { try { return new URL(h.script).hostname; } catch { return "inline script"; } }))).slice(0, 5);
    ghosts.push({ id: "fingerprint", kind: "shapeshifter", ghostName: "The Shapeshifter", severity: fpThird.length ? "high" : "medium",
      title: `Scripts read browser fingerprint signals (${tech.join(", ")})`,
      detail: `Scripts from ${scripts.join(", ")} read ${tech.map((t) => ({ canvas: "canvas pixels", webgl: "the graphics card model", audio: "audio processing quirks", fonts: "installed fonts" } as Record<string, string>)[t] ?? t).join(", ")}. These signals can identify a browser without cookies.`,
      evidence: fp.slice(0, 2).map((h) => h.script),
      laws: pick([ref("GDPR", "fingerprint"), ref("GDPR", "identifiers"), ref("CCPA", "identifiers"), ref("LGPD", "identifiers"), ref("CL21719", "identifiers")]),
      fix: "Treat fingerprinting like cookies: load these scripts only after consent, or replace them with a vendor mode that does not fingerprint (fraud checks may rely on legitimate interest only for that narrow purpose)." });
  }

  // 8e. Watchers on pages with sensitive inputs
  const recorders = raw.trackers.filter((t) => SENSITIVE_RECORDING.has(t.category));
  if (recorders.length && sensitive.length) {
    ghosts.push({ id: "recording-sensitive", kind: "watcher", ghostName: "The Watcher", severity: "high",
      title: `Session recording runs on a page with ${sensitive.join(", ")} fields`,
      detail: `${Array.from(new Set(recorders.map((t) => t.owner))).join(", ")} record clicks, scrolls and typing on a page that asks for ${sensitive.join(", ")}. Unless masked, keystrokes in these fields are sent to the vendor.`,
      evidence: [], laws: pick([ref("GDPR", "sensitive"), ref("GDPR", "security"), ref("CCPA", "sensitive"), ref("LGPD", "sensitive"), ref("CL21719", "sensitive")]),
      fix: "Mask or exclude these inputs in the recorder and disable recording on checkout, login and forms with IDs or health data.",
      code: '<input name="rut" data-hj-suppress data-clarity-mask="true">\n<!-- Hotjar: data-hj-suppress; Clarity: data-clarity-mask; FullStory: class="fs-mask" -->' });
  }

  // 8f. Listener: microphone / camera / location / notification requests on load
  for (const kind of Array.from(new Set(perms.map((h) => h.technique.slice(5))))) {
    const h = perms.find((x) => x.technique === "perm:" + kind)!;
    let host = "inline script"; try { host = new URL(h.script).hostname; } catch { /* inline */ }
    ghosts.push({ id: `perm-${kind}`, kind: "listener", ghostName: "The Listener", severity: kind === "microphone" || kind === "camera" ? "high" : "medium",
      title: `The page asks for ${kind} access as soon as it loads`, who: host,
      detail: `A script from ${host} requested ${kind} access without any click from the visitor${h.thirdParty ? " (third-party script)" : ""}.`, evidence: [h.script],
      laws: pick([ref("GDPR", "minimisation"), ref("LGPD", "minimisation"), ref("CL21719", "minimisation"), ref("CCPA", "minimisation")]),
      fix: `Ask for ${kind} only when the visitor uses the feature that needs it, and explain why first.` });
  }

  // Code snippets for the most common fix
  for (const g of ghosts) if ((g.kind === "lurker" || g.kind === "watcher") && !g.code && raw.consent.bannerFound)
    g.code = "gtag('consent', 'default', {\n  ad_storage: 'denied', analytics_storage: 'denied',\n  ad_user_data: 'denied', ad_personalization: 'denied'\n}); // before any tag loads";


  // Neutral framing: every finding says what the site may legitimately argue and what we cannot verify.
  const ARGUE: Record<string, [string, string]> = {
    lurker: ["The site may treat this tag as necessary, rely on legitimate interest, or apply consent rules only to some regions.", "Consent the visitor gave earlier, in an account or on another visit. We test a brand-new visitor with no prior choices."],
    watcher: ["Recording is often used to fix bugs and usability problems; many tools mask typed text by default.", "Whether masking is switched on, and what is stored on the vendor side."],
    gatekeeper: ["A reject option may sit one click deeper (\"Settings\"). Requirements differ by country.", "Choices offered in other regions or languages."],
    phantom: ["Laws such as GDPR Art. 13(1)(e) allow naming \"recipients or categories of recipients\"; the company may be covered by a category or a separate cookie list.", "Separate cookie policies or vendor lists we did not read."],
    wanderer: ["Transfers can be lawful with adequacy decisions, contractual clauses or certifications.", "Contracts and safeguards between the site and its providers."],
    contradiction: ["Words like \"sell\" or \"share\" can have a narrow legal meaning in the policy (for example, selling for money).", "Internal agreements with these companies. We show the sentence and the observation side by side."],
    mimic: ["The box may be meant as a convenience, not as consent.", "What happens if the form is submitted."],
    silence: ["Rights and contacts may be described in a separate document or page.", "Documents other than the policy page we found."],
    possessor: ["Ad measurement with hashed e-mails may be disclosed in the policy and covered by the visitor's consent.", "Whether the vendor uses the value; we only see that it was transmitted before the form was sent."],
    whisperer: ["ID syncing is common in programmatic advertising and is usually listed under advertising partners in consent tools.", "Which profiles are merged on the vendor side."],
    shapeshifter: ["Fingerprinting signals are often used for fraud prevention and bot detection, which can be a legitimate purpose.", "What the script does with the values after reading them."],
    listener: ["The feature (voice search, store locator, chat) may need this access.", "Whether the browser user would grant it; our browser denies all permission prompts."],
  };
  const STATUS: Record<Severity, string> = { critical: "Possible mismatch", high: "Needs attention", medium: "Worth checking", low: "For information" };
  for (const g of ghosts) {
    const key = g.ghostName === "The Contradiction" ? "contradiction" : g.kind;
    const a = ARGUE[key];
    if (a) { g.siteMayArgue = g.siteMayArgue ?? a[0]; g.notVerified = g.notVerified ?? a[1]; }
    g.status = STATUS[g.severity];
  }

  const order: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  ghosts.sort((a, b) => order[a.severity] - order[b.severity]);
  const penalty = ghosts.reduce((s, g) => s + W[g.severity], 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 55 ? "C" : score >= 35 ? "D" : "F";
  const companies = new Set(raw.trackers.map((t) => t.owner)).size;
  const preCompanies = new Set(pre.map((t) => t.owner)).size;
  const headline = raw.trackers.length === 0
    ? "No third-party trackers observed on this visit."
    : `${companies} compan${companies === 1 ? "y" : "ies"} receive data from this visit, ${preCompanies} before the cookie choice.`;

  const stories = explainCompanies({ flows, idSyncs, leaks, policyText: raw.policy.text, genericRecipients: Boolean((policy as any).genericRecipients) });
  const summary = plainSummary(stories, raw.consent.bannerFound, fp);

  return {
    stories, summary,
    site: { url: raw.url, finalUrl: raw.finalUrl, title: raw.title, scannedAt: raw.scannedAt, serverCountry: raw.siteCountry },
    score, grade, headline,
    counts: { personalDataTypes: new Set(flows.flatMap((f) => f.data)).size, trackers: raw.trackers.length, beforeConsent: pre.length, countries, companies, thirdPartyHosts: raw.thirdPartyHosts.length, cookiesBeforeConsent: raw.cookiesBeforeConsent.length },
    consent: raw.consent, trackers: raw.trackers, policy: { ...policy, url: raw.policy.url }, ghosts,
    flows, idSyncs, fingerprinting: fp, permissions: perms.map((h) => ({ kind: h.technique.slice(5), script: h.script, thirdParty: h.thirdParty })), leakTest: { attempted: Boolean(raw.leakTest?.attempted), field: raw.leakTest?.field, leaks }, sensitiveFields: sensitive,
    laws, errors: raw.errors,
  };
}
