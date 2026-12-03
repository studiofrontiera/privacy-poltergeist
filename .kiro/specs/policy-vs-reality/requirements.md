# Requirements: policy vs reality

## R1 Promise extraction (EN/ES/PT)
THE SYSTEM SHALL extract: no-sale claim, no-sharing claim, essential-cookies-only claim, local-storage-only claim,
named third parties, international-transfer section, rights listed, contact, retention.
Each extracted claim SHALL keep the quoted sentence as evidence.

## R2 Contradictions ("The Liar")
WHEN the policy claims no sale AND advertising trackers are observed THE SYSTEM SHALL raise a critical Liar ghost.
WHEN the policy claims no sharing AND any third-party tracker is observed THE SYSTEM SHALL raise a critical Liar ghost.
WHEN the policy claims only essential cookies AND non-essential trackers are observed THE SYSTEM SHALL raise a critical Liar ghost.
WHEN the policy claims local-only storage AND recipients are abroad THE SYSTEM SHALL raise a critical Liar ghost.

## R3 Omissions
WHEN an observed recipient is not named in the policy THE SYSTEM SHALL raise a Phantom Recipient ghost.
WHEN recipients are outside the EU/adequate list and Chile AND no transfer section exists THE SYSTEM SHALL raise a Wanderer ghost.

## R4 Robustness
Headings must not glue onto quoted sentences. Text under 80 words is "no policy".
