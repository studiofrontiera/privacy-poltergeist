# How Kiro was used

Privacy Poltergeist was built spec-first. Everything Kiro used lives in [`.kiro/`](.kiro).

## Steering (4 docs)
- `product.md`: who the users are, the ghost vocabulary, and the "evidence first, never claim legal certainty" rule.
- `tech.md`: stack constraints (no UI framework, data-not-code for trackers and laws, scan under 45 s, SSRF guard on every URL).
- `structure.md`: the three-layer rule: the scanner collects facts, the policy reader extracts promises, the report compares them.
- `privacy-laws.md`: a GDPR / CCPA / LGPD / Chile 21.719 cheat sheet, included only when report, policy or law files are open (`fileMatch`), so the agent cites articles consistently without that context in every chat.

## Specs (6 features)
Each has requirements in EARS form ("WHEN ... THE SYSTEM SHALL ..."), a design and a task list:
`scanner`, `policy-vs-reality`, `haunted-report`, `data-flows`, `gpc-signal`, `dark-patterns`.
The requirement IDs (R1-R7) are referenced from tasks, so every task traces back to a requirement.

## Hooks (4)
- **Run tests on save**: any change in `src/` or `test/` runs `npm test` + `tsc`. The hook prompt fixes the code, never the test.
- **Every ghost rule has a test and a law reference**: editing `build.ts` makes the agent list ghost kinds, write any missing test, and check that every cited law key exists in `laws.json`.
- **Validate tracker data**: editing `trackers.json` validates the schema and categories.
- **Refresh demo sample** (manual): re-scans the haunted demo shop and regenerates the offline sample report.

## MCP
`.kiro/settings/mcp.json` configures the Playwright MCP server (to drive a real browser while debugging consent banners) and a fetch server (to read real privacy policies while tuning the EN/ES/PT promise extractor).

## Testing approach
`node:test` suites cover tracker matching, the SSRF guard, the policy reader in three languages and every ghost rule.
A property-style test generates hundreds of random first-party hosts and asserts none is misclassified as a tracker.

## Kiro sessions log
Honest split of the work, kept up to date:
- Specs, steering, hooks and the first implementation of `scanner`, `policy-vs-reality`, `haunted-report` and `data-flows` (tasks 1-8) were written spec-first with an AI coding assistant, following the same requirement IDs.
- Tasks executed inside Kiro: _added after each Kiro session (spec, task numbers, what the hooks caught)._
