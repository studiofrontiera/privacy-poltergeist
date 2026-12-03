# Requirements: Global Privacy Control check (CCPA)

## R1
THE SYSTEM SHALL run an optional third pass with the `Sec-GPC: 1` request header and `navigator.globalPrivacyControl = true`.
## R2
WHEN advertising trackers still fire under GPC THE SYSTEM SHALL raise a "The Deaf Ghost" finding (CCPA Regs. 7025) with severity high.
## R3
The extra pass SHALL add at most 10 s to a scan and SHALL be skipped when CCPA is not among selected laws.
