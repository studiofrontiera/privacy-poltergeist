import type { LawId } from "./build.js";

/** Which privacy laws are relevant for this scan: the visitor's location and the site's target market. */
const EEA = new Set(["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE","IS","LI","NO"]);
const EU_TLD = new Set([...Array.from(EEA).map((c) => c.toLowerCase()), "eu", "gr"]);
const NAME: Record<LawId, string> = { GDPR: "EU GDPR", CCPA: "California CCPA", LGPD: "Brazil LGPD", CL21719: "Chile Ley 21.719" };

export type Jurisdiction = { laws: LawId[]; reasons: string[] };

export function pickLaws(o: { visitorCountry?: string; visitorRegion?: string; siteHost?: string }): Jurisdiction {
  const laws = new Set<LawId>();
  const reasons: string[] = [];
  const add = (l: LawId, why: string) => { if (!laws.has(l)) { laws.add(l); reasons.push(`${NAME[l]}: ${why}`); } };
  const c = (o.visitorCountry ?? "").toUpperCase();
  if (EEA.has(c)) add("GDPR", `you are visiting from ${c}`);
  if (c === "US" && (o.visitorRegion ?? "").toUpperCase() === "CA") add("CCPA", "you are visiting from California");
  if (c === "BR") add("LGPD", "you are visiting from Brazil");
  if (c === "CL") add("CL21719", "you are visiting from Chile");
  const tld = (o.siteHost ?? "").toLowerCase().split(".").pop() ?? "";
  if (tld === "cl") add("CL21719", "the site uses a Chilean domain (.cl)");
  if (tld === "br") add("LGPD", "the site uses a Brazilian domain (.br)");
  if (EU_TLD.has(tld)) add("GDPR", `the site uses a European domain (.${tld})`);
  if (!laws.size) add("GDPR", "no local law matched, so GDPR is used as the international reference");
  return { laws: Array.from(laws), reasons };
}
