---
inclusion: always
---
# Structure

```
src/scanner/   scan.ts (two-pass visit: before / after "Accept"), domains.ts (tracker matching), guard.ts (SSRF)
src/policy/    analyze.ts (reads the privacy policy, extracts testable promises, EN/ES/PT)
src/report/    build.ts (turns observations + promises into ghosts, score, law references, fixes)
src/data/      trackers.json, laws.json
api/           scan.ts (HTTP endpoint)
public/        index.html (haunted-house report UI), haunted-shop/ (deliberately bad demo site), samples/
scripts/       scan.ts (CLI)
test/          node:test suites
```
Rule: scanner collects facts, policy reader extracts promises, report compares. Keep these layers separate.
