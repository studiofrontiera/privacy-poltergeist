import { test } from "node:test";
import assert from "node:assert/strict";
import { matchTracker, registrableDomain } from "../src/scanner/domains.js";
import { isPrivate } from "../src/scanner/guard.js";

test("registrable domain handles multi-part TLDs", () => {
  assert.equal(registrableDomain("www.shop.com.br"), "shop.com.br");
  assert.equal(registrableDomain("a.b.example.com"), "example.com");
});

test("matches trackers by host suffix and path hints", () => {
  assert.equal(matchTracker("https://connect.facebook.net/en_US/fbevents.js")?.owner, "Meta");
  assert.equal(matchTracker("https://region1.google-analytics.com/g/collect")?.category, "analytics");
  assert.equal(matchTracker("https://www.facebook.com/tr?id=1")?.owner, "Meta");
  assert.equal(matchTracker("https://www.facebook.com/somepage"), null, "plain facebook.com page is not the pixel");
  assert.equal(matchTracker("https://example.org/app.js"), null);
});

// Property-style check: random first-party hosts must never be classified as trackers.
test("random unrelated hosts never match", () => {
  const alpha = "abcdefghijklmnopqrstuvwxyz";
  for (let i = 0; i < 500; i++) {
    const name = Array.from({ length: 8 + (i % 7) }, (_, k) => alpha[(i * 31 + k * 17) % 26]).join("");
    assert.equal(matchTracker(`https://${name}-store.example/${name}.js`), null);
  }
});

test("SSRF guard flags private ranges", () => {
  for (const ip of ["10.0.0.1", "127.0.0.1", "192.168.1.5", "172.20.0.1", "169.254.169.254"]) assert.equal(isPrivate(ip), true, ip);
  assert.equal(isPrivate("8.8.8.8"), false);
});
