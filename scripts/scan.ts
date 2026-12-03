import { chromium } from "playwright-core";
import { scanSite } from "../src/scanner/scan.js";
import { buildReport } from "../src/report/build.js";
import { writeFileSync, mkdirSync } from "node:fs";

const url = process.argv[2];
const out = process.argv[3];
if (!url) { console.error("usage: tsx scripts/scan.ts <url> [out.json]"); process.exit(1); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", args: ["--no-sandbox"], ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}) });
const raw = await scanSite(browser, url, { screenshot: false });
await browser.close();
const report = buildReport(raw);
if (out) { mkdirSync(out.replace(/\/[^/]+$/, ""), { recursive: true }); writeFileSync(out, JSON.stringify(report, null, 2)); }
console.log(report.headline, "| score", report.score, report.grade);
for (const g of report.ghosts) console.log(`[${g.severity}] ${g.ghostName}: ${g.title}`);
if (report.errors.length) console.log("errors:", report.errors);
