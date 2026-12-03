---
inclusion: always
---
# Product: Privacy Poltergeist

Privacy Poltergeist visits a website like a first-time guest and reveals the "ghosts":
third parties that collect data before consent, data flowing to other countries, and privacy
policies whose promises contradict what the site actually does.

Users
- Visitors (B2C): "what does this site know about me?" Free, shareable result.
- Site owners and web agencies (B2B): evidence, law references and concrete fixes.

Principles
- Evidence first: every ghost cites what we observed (request URL, quoted policy sentence).
- Plain language in titles; legal references only in owner mode.
- Never claim legal certainty. Say "possible violation", link the article, suggest a fix.
- Halloween metaphor is consistent: each finding type is a named ghost
  (Lurker, Watcher, Wanderer, Phantom Recipient, Liar, Mimic, Silence, Gatekeeper).

## Neutral framing (owner decision, 3 Dec 2026)
- Never call a site a violator, liar or criminal. Report what a browser observed and what the policy text says, side by side.
- Every finding carries `status` (Possible mismatch / Needs attention / Worth checking / For information), `siteMayArgue` (the legitimate explanation the site may have: consent given elsewhere, legitimate interest, categories of recipients, fraud prevention) and `notVerified` (what an outside scan cannot see).
- No speculative harm scenarios. Consent the user gave is not a problem; the tool shows what actually happens after that consent.
