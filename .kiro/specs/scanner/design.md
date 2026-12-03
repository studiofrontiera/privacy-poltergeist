# Design: scanner

`scanSite(browser, url)`:
1. Context A (fresh). Listen to `request` events -> Map<owner|category, hit>.
2. `goto(domcontentloaded)` -> `settle()` = networkidle (12 s cap) + wheel scroll + wait.
3. Snapshot cookies, links (policy link, "Do Not Sell" link), pre-ticked boxes.
4. `findButtons()` scans all frames for visible buttons; regex ACCEPT_RE / REJECT_RE.
5. Swap listener to an "after" map, click accept, settle again.
6. Open policy link in a new page, take `innerText` (120k chars cap).
7. Resolve tracker hosts with `dns.resolve4` + `geoip-lite`.
Output `RawScan` (see `scan.ts`). Hits seen before consent are not repeated in "after".
