import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../src/report/build.js";
import type { RawScan } from "../src/scanner/scan.js";

const base = (over: Partial<RawScan>): RawScan => ({
  url: "https://shop.test", finalUrl: "https://shop.test/", scannedAt: "2026-12-03T00:00:00Z", title: "Shop",
  consent: { bannerFound: true, acceptClicked: true, acceptText: "Accept", hasRejectButton: true },
  trackers: [], cookiesBeforeConsent: [], thirdPartyHosts: [], policy: {}, doNotSellLink: true, preTickedBoxes: [], errors: [], ...over,
});
const meta = { owner: "Meta", category: "advertising", country: "US", domain: "facebook.net", hosts: ["connect.facebook.net"], requests: 1, sampleUrl: "https://connect.facebook.net/x.js" };
const policy = (s: string) => s + " Filler sentence for length, describing ordinary data processing in a store.".repeat(12);

test("clean site scores 100 when policy is complete", () => {
  const r = buildReport(base({ policy: { url: "p", text: policy("You have the right of access, rectification, erasure, portability and objection, and may complain to the supervisory authority. Contact privacy@shop.test.") } }));
  assert.equal(r.score, 100);
  assert.equal(r.ghosts.length, 0);
});

test("pre-consent ad pixel is a critical Lurker", () => {
  const r = buildReport(base({ trackers: [{ ...meta, phase: "before-consent" }] }));
  const g = r.ghosts.find((x) => x.kind === "lurker");
  assert.ok(g); assert.equal(g!.severity, "critical");
});

test("'we do not sell' plus ad tracker is a Liar", () => {
  const r = buildReport(base({ trackers: [{ ...meta, phase: "after-consent" }], policy: { text: policy("We do not sell your personal data. Meta is used for ads.") } }));
  assert.ok(r.ghosts.some((g) => g.id === "liar-sale"));
  assert.ok(!r.ghosts.some((g) => g.kind === "phantom"), "Meta is disclosed");
});

test("law filter removes other laws' references", () => {
  const r = buildReport(base({ trackers: [{ ...meta, phase: "before-consent" }] }), ["CL21719"]);
  for (const g of r.ghosts) for (const l of g.laws) assert.equal(l.law, "CL21719");
});

test("score never leaves 0..100", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ...meta, owner: "Co" + i, domain: i + ".test", phase: "before-consent" as const }));
  const r = buildReport(base({ trackers: many, consent: { bannerFound: false, acceptClicked: false, hasRejectButton: false } }));
  assert.ok(r.score >= 0 && r.score <= 100);
});

test("generic 'advertising partners' wording lowers an unnamed recipient to information", () => {
  const r = buildReport(base({ trackers: [{ ...meta, phase: "after-consent" }], policy: { text: policy("We share data with advertising partners for marketing, based on your consent.") } }));
  const g = r.ghosts.find((x) => x.kind === "phantom");
  assert.ok(g); assert.equal(g!.severity, "low"); assert.equal(g!.status, "For information");
  assert.ok(g!.siteMayArgue && g!.notVerified);
  assert.ok(r.policy.legalBases.consent);
});

import { pickLaws } from "../src/report/jurisdiction.js";
test("laws follow the visitor and the site, not a fixed list", () => {
  assert.deepEqual(pickLaws({ visitorCountry: "CL", siteHost: "www.example.com" }).laws, ["CL21719"]);
  assert.deepEqual(pickLaws({ visitorCountry: "CL", siteHost: "tienda.com.br" }).laws, ["CL21719", "LGPD"]);
  assert.deepEqual(pickLaws({ visitorCountry: "US", visitorRegion: "TX", siteHost: "shop.com" }).laws, ["GDPR"]);
  assert.deepEqual(pickLaws({ visitorCountry: "DE", siteHost: "x.de" }).laws, ["GDPR"]);
});
