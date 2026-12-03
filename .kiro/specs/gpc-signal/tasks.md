# Tasks: GPC signal
- [ ] 1. Add `gpcPass` to `scanSite`: new context with extraHTTPHeaders `Sec-GPC: 1` and an init script setting `navigator.globalPrivacyControl` (R1, R3)
- [ ] 2. Add `trackersUnderGpc` to `RawScan` and the "deaf" ghost kind in `buildReport` with law ref `CCPA gpc` (R2)
- [ ] 3. Unit test in `test/report.test.ts` for the new ghost (R2)
