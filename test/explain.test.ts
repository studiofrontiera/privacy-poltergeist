import { test } from "node:test";
import assert from "node:assert/strict";
import { explainCompanies, plainSummary, policyMention } from "../src/report/explain.js";

const flows: any[] = [
  { owner: "Google", category: "analytics", country: "US", phase: "after-consent", data: ["ip-address", "page-url"], examples: [], requests: 3 },
  { owner: "Meta", category: "advertising", country: "US", phase: "before-consent", data: ["ip-address", "email-hash"], examples: [], requests: 2 },
  { owner: "Hotjar", category: "session-recording", country: "MT", phase: "before-consent", data: ["ip-address", "session-replay"], examples: [], requests: 1 },
];

test("stories are sorted by how personal the data is and speak plainly", () => {
  const s = explainCompanies({ flows, idSyncs: [], leaks: [{ owner: "Meta", host: "facebook.com", how: "SHA-256 hash", phase: "before-consent", sample: "" }], policyText: "We use Google Analytics to count visitors. ".repeat(10), genericRecipients: false });
  assert.deepEqual(s.map((x) => x.owner), ["Meta", "Hotjar", "Google"]);
  assert.match(s[0].oneLine, /e-mail you typed into a form, before you pressed send/);
  assert.equal(s[1].country, "Malta");
  assert.equal(s[2].policyMentions, "named");
  assert.equal(s[0].policyMentions, "not-found");
  assert.ok(s[0].acrossSites);
  assert.equal(s[0].optOut, "https://www.facebook.com/adpreferences/");
});

test("policy mention handles aliases, generic recipients and missing policies", () => {
  const txt = "We share data with Facebook for advertising. ".repeat(10);
  assert.equal(policyMention("Meta", txt, false), "named");
  assert.equal(policyMention("Criteo", txt, true), "generic");
  assert.equal(policyMention("Criteo", "", false), "no-policy");
});

test("summary says how many companies and who got contact data", () => {
  const s = explainCompanies({ flows, idSyncs: [], leaks: [], genericRecipients: false });
  const sum = plainSummary(s, true);
  assert.equal(sum.title, "3 companies know you were here");
  assert.ok(sum.lines.some((l) => /2 of them got it before you could answer/.test(l)));
  assert.ok(sum.lines.some((l) => /Meta received your contact details/.test(l)));
});
