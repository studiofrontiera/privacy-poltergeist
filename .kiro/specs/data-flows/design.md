# Design: Data flows

- `src/scanner/scan.ts` keeps a capped list of third-party requests `{url, host, body, phase}` (max 2000, body 4 KB) plus `fingerprint[]` gathered by an init script that wraps `HTMLCanvasElement.toDataURL`, `CanvasRenderingContext2D.getImageData`, `WebGLRenderingContext.getParameter` (37445/37446), `OfflineAudioContext` and `measureText` bursts; caller script found from `new Error().stack`.
- Canary leak test runs in pass 1 (before consent): first visible `input[type=email]` or name/id/placeholder matching email/correo; type canary, press Tab, wait 3 s.
- `src/analysis/dataflow.ts` is pure: `classifyRequest(req, ctx)` returns data kinds with the parameter that revealed them; `analyzeFlows(raw)` groups by company and detects ID-sync; `findLeaks(requests, canary)` checks encodings. All unit-tested without a browser.
- `buildReport` adds `flows`, `fingerprinting`, `leakTest` and four ghost kinds: possessor (canary/e-mail leak), whisperer (ID sync), shapeshifter (fingerprinting), and raises watcher severity on sensitive pages.
- UI: new tab "What data leaves" with one row per company and coloured chips per data kind; leak test banner; owner mode shows code fixes.
