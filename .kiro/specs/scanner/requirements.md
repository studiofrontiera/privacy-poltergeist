# Requirements: two-pass scanner

## R1 First-visit observation
WHEN a URL is submitted THE SYSTEM SHALL open it in a fresh browser context with no cookies
AND record every network request, cookie and third-party host until the network settles (max 12 s) plus 4 s.

## R2 Consent interaction
WHEN a consent banner is detected (accept button text in EN/ES/PT/DE/FR/IT, also inside iframes, or a known CMP script)
THE SYSTEM SHALL click the accept button AND record requests that appear only after acceptance as "after-consent".
THE SYSTEM SHALL record whether a reject option is visible on the first layer.

## R3 Tracker identification
THE SYSTEM SHALL map each request to {owner, category, owner country} using `trackers.json`,
matching the longest host suffix and honouring `pathHint` for broad domains (google.com, facebook.com).

## R4 Data location
THE SYSTEM SHALL resolve each tracker host to an IP and look up the server country (offline GeoIP).

## R5 Policy discovery
THE SYSTEM SHALL find the privacy policy link (privacy/privacidad/privacidade/datenschutz…) and fetch its text.

## R6 Forms
THE SYSTEM SHALL report checked marketing/consent checkboxes on the landing page.

## R7 Safety
THE SYSTEM SHALL refuse private, loopback and link-local targets.
