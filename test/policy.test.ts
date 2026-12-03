import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePolicy } from "../src/policy/analyze.js";

const filler = " This sentence is filler text that makes the document long enough to count as a real privacy policy.".repeat(12);

test("short or missing text is not a policy", () => {
  assert.equal(analyzePolicy(undefined).found, false);
  assert.equal(analyzePolicy("Privacy. We care.").found, false);
});

test("extracts English promises with evidence", () => {
  const p = analyzePolicy("We do not sell your personal data. We only use strictly necessary cookies. We use Google Analytics." + filler);
  assert.equal(p.claimsNoSale, true);
  assert.equal(p.claimsEssentialOnly, true);
  assert.ok(p.mentionedOwners.includes("Google"));
  assert.match(p.evidence.noSale, /do not sell/);
});

test("Spanish and Portuguese claims", () => {
  const es = analyzePolicy("No vendemos sus datos. Tiene derecho de acceso, rectificación, supresión, oposición y portabilidad. Transferencia internacional a Estados Unidos." + filler);
  assert.equal(es.claimsNoSale, true);
  assert.equal(es.mentionsInternationalTransfer, true);
  assert.equal(es.rights.access && es.rights.erasure && es.rights.portability, true);
  const pt = analyzePolicy("Não vendemos seus dados. Os dados são armazenados apenas no Brasil." + filler);
  assert.equal(pt.claimsNoSale, true);
  assert.ok(pt.claimsLocalStorageOnly);
});

test("headings do not glue onto evidence sentences", () => {
  const p = analyzePolicy("Sharing\nWe do not sell your personal data." + filler);
  assert.equal(p.evidence.noSale, "We do not sell your personal data.");
});
