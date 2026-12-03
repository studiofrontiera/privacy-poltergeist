# Requirements: Data flows (what personal data leaves, and to whom)

Goal: turn "company X is present" into "company X received *these* pieces of your personal data, at *this* moment, under *this* legal duty".

## R1 Data categories per recipient
WHEN the scanner records a third-party request THE SYSTEM SHALL classify which personal-data categories it carries, from URL parameters and request body:
page address (browsing history), page title, persistent identifier (cookie ID / client ID), click ID, device data (screen, language, platform), location, e-mail (plain or hashed), phone (plain or hashed).

## R2 Identifier syncing
WHEN a request to one company carries a user identifier or a redirect to another tracking company (cookie-sync / user-sync / getuid / idmatch endpoints) THE SYSTEM SHALL report an ID-sync flow "A passes your ID to B".

## R3 Browser fingerprinting
WHEN page scripts read canvas pixels, WebGL renderer strings, build an OfflineAudioContext or enumerate many fonts THE SYSTEM SHALL record the technique and the script URL, and mark it third-party when the script host is not the site's own domain.

## R4 Form leak test (canary)
WHEN the page has a visible e-mail field THE SYSTEM SHALL type a canary address (never submit the form), move focus away, and report every third party that receives the address in plain text, URL-encoded, Base64, SHA-256, MD5 or SHA-1 form, together with whether this happened before consent.

## R5 Sensitive context
WHEN session recording is active on a page with password, card, national ID (RUT/CPF/SSN) or health fields THE SYSTEM SHALL raise the severity and name the field types.

## R6 Legal mapping and fixes
Each new finding SHALL cite the relevant articles (GDPR / ePrivacy, CCPA, LGPD, Chile Ley 21.719) and give a concrete fix, with a code snippet where one exists.

## Non-goals
Decrypting payloads, logging in, submitting forms, storing raw request bodies in the report.
