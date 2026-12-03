import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { classifyRequest, analyzeFlows, findLeaks, CANARY, type ReqRecord } from "../src/analysis/dataflow.js";
import { buildReport } from "../src/report/build.js";
import type { RawScan } from "../src/scanner/scan.js";

const ctx = { siteHost: "www.shop.test", title: "Shop Test | Candles and more" };
const R = (url: string, body?: string, phase: ReqRecord["phase"] = "before-consent"): ReqRecord => ({ url, host: new URL(url).hostname, body, phase });
const kinds = (r: ReqRecord) => classifyRequest(r, ctx).map((c) => c.kind);

test("GA4 hit carries page URL, title, client ID and screen", () => {
  const k = kinds(R("https://www.google-analytics.com/g/collect?v=2&tid=G-X&cid=1301020565.1796306491&sr=1280x800&ul=en-us&dl=https%3A%2F%2Fwww.shop.test%2Fcart&dt=Shop%20Test%20%7C%20Candles%20and%20more"));
  for (const want of ["page-url", "page-title", "persistent-id", "device"]) assert.ok(k.includes(want as any), want);
});

test("Meta advanced matching hash is an e-mail hash", () => {
  const h = createHash("sha256").update("ann@mail.test").digest("hex");
  assert.ok(kinds(R(`https://www.facebook.com/tr?id=1&ev=Lead&ud[em]=${h}`)).includes("email-hash"));
});

test("plain e-mail in a JSON body is detected", () => {
  assert.ok(kinds(R("https://analytics.tiktok.com/api/v2/pixel", JSON.stringify({ context: { user: { email: "ann@mail.test" } } }))).includes("email"));
});

test("cookie sync between ad networks becomes an ID-sync flow", () => {
  const { idSyncs } = analyzeFlows([
    R("https://b1sync.outbrain.com/usersync/gumgum/?puid=u_1&cb=https%3A%2F%2Fusersync.gumgum.com%2Fusersync", undefined, "after-consent"),
    R("https://ib.adnxs.com/getuid?https://umto.cnn.com/user-sync?zwmc=$UID", undefined, "after-consent"),
  ], ctx);
  assert.ok(idSyncs.length >= 2);
  assert.ok(idSyncs.some((s) => s.from === "Outbrain"));
});

test("canary leaks are found in every encoding, first-party ignored", () => {
  const sha = createHash("sha256").update(CANARY).digest("hex");
  const leaks = findLeaks([
    R(`https://www.facebook.com/tr?ud[em]=${sha}`),
    R("https://static.hotjar.com/x", JSON.stringify({ v: CANARY })),
    R("https://api.shop.test/subscribe?e=" + encodeURIComponent(CANARY)),
  ], "www.shop.test");
  assert.equal(leaks.length, 2);
  assert.ok(leaks.some((l) => l.owner === "Meta" && l.how === "SHA-256 hash"));
});

const base = (over: Partial<RawScan>): RawScan => ({
  url: "https://www.shop.test", finalUrl: "https://www.shop.test/", scannedAt: "2026-12-03T00:00:00Z", title: "Shop",
  consent: { bannerFound: true, acceptClicked: true, acceptText: "Accept", hasRejectButton: true },
  trackers: [], cookiesBeforeConsent: [], thirdPartyHosts: [], policy: {}, doNotSellLink: true, preTickedBoxes: [], errors: [], ...over,
});

test("report: Possessor, Shapeshifter and sensitive Watcher ghosts", () => {
  const sha = createHash("sha256").update(CANARY).digest("hex");
  const r = buildReport(base({
    requests: [R(`https://www.facebook.com/tr?ud[em]=${sha}`)],
    leakTest: { attempted: true, field: "email" },
    fingerprinting: [{ technique: "canvas", script: "https://fp.vendor.test/fp.js", thirdParty: true }],
    sensitiveFields: ["national ID"],
    trackers: [{ owner: "Hotjar", category: "session-recording", country: "MT", domain: "hotjar.com", hosts: ["static.hotjar.com"], requests: 1, sampleUrl: "https://static.hotjar.com/c.js", phase: "after-consent" }],
  }));
  const k = r.ghosts.map((g) => g.kind);
  assert.ok(k.includes("possessor")); assert.ok(k.includes("shapeshifter"));
  assert.ok(r.ghosts.some((g) => g.id === "recording-sensitive" && g.severity === "high"));
  assert.equal(r.leakTest.leaks.length, 1);
  assert.ok(r.flows.find((f) => f.owner === "Meta")?.data.includes("email-hash"));
});

test("Google hashed e-mail format is a hash, not plain text; Base64url canary is caught", () => {
  const b64 = createHash("sha256").update(CANARY).digest("base64url");
  const k = kinds(R(`https://www.google.com/ccm/collect?en=page_view&em=tv.1~em.${b64}`));
  assert.ok(k.includes("email-hash")); assert.ok(!k.includes("email"));
  assert.ok(!kinds(R("https://www.google.com/ccm/collect?em=1")).includes("email"));
  const leaks = findLeaks([R(`https://www.google.com/ccm/collect?em=tv.1~em.${b64}`)], "www.shop.test");
  assert.match(leaks[0]?.how ?? "", /SHA-256 hash \(Base64/);
});
