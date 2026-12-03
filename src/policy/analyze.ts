/** Rule-based reader of a privacy policy (EN/ES/PT). Extracts *promises* we can test against observed behaviour. */
export type PolicyClaims = {
  found: boolean;
  words: number;
  language?: "en" | "es" | "pt";
  mentionedOwners: string[];          // third parties the policy names
  mentionsInternationalTransfer: boolean;
  mentionsCookies: boolean;
  claimsNoSale: boolean;               // "we do not sell your data"
  claimsNoSharing: boolean;            // "we do not share your data with third parties"
  claimsEssentialOnly: boolean;        // "we only use strictly necessary cookies"
  claimsLocalStorageOnly?: string;     // "data is stored only in the EU/Chile/Brazil"
  rights: { access: boolean; rectification: boolean; erasure: boolean; portability: boolean; objection: boolean; complaint: boolean };
  hasContact: boolean;
  mentionsRetention: boolean;
  legalBases: { consent: boolean; legitimateInterest: boolean; contract: boolean };
  genericRecipients?: string;          // e.g. "advertising partners": recipients described by category
  evidence: Record<string, string>;    // claim -> quoted sentence
};

const OWNER_ALIASES: Record<string, RegExp> = {
  "Google": /\bgoogle\b|doubleclick|google analytics|youtube/i,
  "Meta": /\bmeta\b|facebook|instagram/i,
  "TikTok (ByteDance)": /tiktok|bytedance/i,
  "Hotjar": /hotjar/i,
  "Microsoft": /microsoft|clarity|\bbing\b/i,
  "LinkedIn (Microsoft)": /linkedin/i,
  "X Corp": /twitter|\bx corp\b/i,
  "Pinterest": /pinterest/i,
  "Snap": /snapchat|\bsnap inc/i,
  "Criteo": /criteo/i,
  "Taboola": /taboola/i,
  "Outbrain": /outbrain/i,
  "Xandr (Microsoft)": /xandr|appnexus/i,
  "Amazon": /amazon/i,
  "HubSpot": /hubspot/i,
  "Klaviyo": /klaviyo/i,
  "Intercom": /intercom/i,
  "Zendesk": /zendesk/i,
  "Mixpanel": /mixpanel/i,
  "Amplitude": /amplitude/i,
  "Twilio Segment": /segment/i,
  "FullStory": /fullstory/i,
  "Yandex Metrica": /yandex/i,
  "Yandex": /yandex/i,
  "New Relic": /new relic/i,
  "Sentry": /sentry/i,
  "Cloudflare": /cloudflare/i,
  "Mercado Libre": /mercado ?libre/i,
  "RD Station": /rd station/i,
  "Comscore": /comscore/i,
};

const P = {
  transfer: /(international transfer|transfer(red)? (outside|to countries)|outside (the )?(eu|eea|european)|third countr|standard contractual clauses|transferencia(s)? internacional|fuera de (chile|la uni[oó]n europea|nuestro pa[ií]s)|transfer[eê]ncia internacional|fora do brasil|united states|estados unidos)/i,
  cookies: /(cookie|píxel|pixel|rastreador|tracker)/i,
  noSale: /(we (do not|don.t|never) sell|no vendemos|não vendemos|nunca vendemos|no venderemos)/i,
  noShare: /(we (do not|don.t|never) share (your )?(personal )?(data|information) with third|no (compartimos|cedemos) (sus |tus )?datos|não compartilhamos (seus )?dados|no se compartir[aá]n con terceros)/i,
  essentialOnly: /(only (use )?(strictly )?(necessary|essential) cookies|solo (utilizamos )?cookies (t[eé]cnicas|necesarias|esenciales)|apenas cookies (essenciais|necess[aá]rios))/i,
  localOnly: /(stored (only )?(with)?in the (eu|european union|eea)|almacenad[oa]s? (exclusivamente |solo |únicamente )?en chile|armazenad[oa]s? (apenas |exclusivamente )?no brasil)/i,
  access: /(right (of|to) access|access to (the |your )?(data|information|personal)|derecho (de|a) acceso|direito de acesso|acceder a (sus|tus) datos)/i,
  rect: /(rectif|correct(ion)? of|retificação|corre[cç][aã]o)/i,
  erase: /(erasure|delet(e|ion)|right to be forgotten|supresi[oó]n|cancelaci[oó]n|eliminaci[oó]n|elimina[cç][aã]o|exclus[aã]o)/i,
  port: /(portabil)/i,
  object: /(object(ion)?|oposici[oó]n|oposi[cç][aã]o|opt[- ]out)/i,
  complaint: /(supervisory authority|data protection authority|lodge a complaint|agencia de protecci[oó]n de datos|autoridad de control|ANPD|reclamo|reclama[cç][aã]o)/i,
  contact: /([\w.+-]+@[\w-]+\.[\w.]+|data protection officer|\bDPO\b|delegado de protecci[oó]n|encarregado)/i,
  consent: /(your consent|with consent|consentimiento|consentimento|you agree|usted acepta|autoriza)/i,
  legit: /(legitimate interest|inter[eé]s leg[ií]timo|leg[ií]timo inter[eé]s|interesse leg[ií]timo)/i,
  contract: /(performance of (a|the) contract|necessary (for|to perform) (the|a|our) contract|ejecuci[oó]n (de un|del) contrato|execu[cç][aã]o (de )?contrato)/i,
  generic: /(advertising partners|marketing partners|analytics providers|third[- ]party (service )?providers|service providers|business partners|socios (comerciales|publicitarios|estrat[eé]gicos)|proveedores (de servicios|tecnol[oó]gicos|externos)|empresas relacionadas|terceros proveedores|parceiros (comerciais|de publicidade)|prestadores de servi[cç]os)/i,
  retention: /(retain|retention|keep your (data|information) for|conservaremos|plazo de conservaci[oó]n|per[ií]odo de conservaci[oó]n|reten[cç][aã]o|armazenaremos por)/i,
};

function sentenceAround(text: string, re: RegExp): string | undefined {
  const m = text.match(re);
  if (!m || m.index === undefined) return undefined;
  const start = Math.max(0, text.lastIndexOf(".", m.index) + 1);
  const endDot = text.indexOf(".", m.index + m[0].length);
  const end = endDot === -1 ? Math.min(text.length, m.index + 200) : Math.min(endDot + 1, m.index + 300);
  return text.slice(start, end).replace(/\s+/g, " ").trim().slice(0, 280);
}

function detectLanguage(t: string): "en" | "es" | "pt" {
  const s = t.toLowerCase();
  const score = (ws: string[]) => ws.reduce((n, w) => n + (s.split(` ${w} `).length - 1), 0);
  const en = score(["the", "and", "your", "we"]), es = score(["los", "las", "sus", "datos", "para"]), pt = score(["os", "seus", "dados", "não", "você"]);
  return es >= en && es >= pt ? "es" : pt > en ? "pt" : "en";
}

export function analyzePolicy(text?: string): PolicyClaims {
  const t = (text ?? "").replace(/\s*\n+\s*/g, ". ").replace(/\.(\s*\.)+/g, ".").replace(/\s+/g, " ");
  const empty = { access: false, rectification: false, erasure: false, portability: false, objection: false, complaint: false };
  if (t.split(" ").length < 80) {
    return { found: false, words: 0, legalBases: { consent: false, legitimateInterest: false, contract: false }, mentionedOwners: [], mentionsInternationalTransfer: false, mentionsCookies: false, claimsNoSale: false, claimsNoSharing: false, claimsEssentialOnly: false, rights: empty, hasContact: false, mentionsRetention: false, evidence: {} };
  }
  const evidence: Record<string, string> = {};
  const has = (key: string, re: RegExp) => { const s = sentenceAround(t, re); if (s) evidence[key] = s; return Boolean(s); };
  const local = t.match(P.localOnly);
  const generic = t.match(P.generic);
  if (generic) has("generic", P.generic);
  return {
    found: true,
    words: t.split(" ").length,
    language: detectLanguage(t),
    mentionedOwners: Object.entries(OWNER_ALIASES).filter(([, re]) => re.test(t)).map(([o]) => o),
    mentionsInternationalTransfer: has("transfer", P.transfer),
    mentionsCookies: P.cookies.test(t),
    claimsNoSale: has("noSale", P.noSale),
    claimsNoSharing: has("noShare", P.noShare),
    claimsEssentialOnly: has("essentialOnly", P.essentialOnly),
    claimsLocalStorageOnly: local ? (has("localOnly", P.localOnly), local[0]) : undefined,
    rights: { access: P.access.test(t), rectification: P.rect.test(t), erasure: P.erase.test(t), portability: P.port.test(t), objection: P.object.test(t), complaint: P.complaint.test(t) },
    hasContact: P.contact.test(t),
    mentionsRetention: P.retention.test(t),
    legalBases: { consent: has("consent", P.consent), legitimateInterest: has("legit", P.legit), contract: P.contract.test(t) },
    genericRecipients: generic ? generic[0] : undefined,
    evidence,
  };
}
