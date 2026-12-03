---
inclusion: always
---
# Tech steering

- TypeScript strict, ESM, Node 22. No UI framework: `public/index.html` is plain HTML/CSS/JS.
- Browser automation: `playwright-core`. Locally `CHROME_PATH`; on Vercel `@sparticuz/chromium`.
- One serverless endpoint `api/scan.ts` (Vercel, maxDuration 60 s). Keep a scan under 45 s.
- Data, not code: trackers live in `src/data/trackers.json`, law references in `src/data/laws.json`.
  Adding a tracker or law must never require touching rule code.
- Tests: `node --test` via tsx (`npm test`). Every rule in `src/report/build.ts` has a test.
- Security: every user URL goes through `assertPublicUrl` (SSRF guard). Never store scanned content.
- No paid APIs required. Optional LLM reading of policies must degrade to the rule-based reader.
