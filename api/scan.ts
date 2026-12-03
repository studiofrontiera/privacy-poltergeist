import type { IncomingMessage, ServerResponse } from "node:http";
import { scanSite } from "../src/scanner/scan.js";
import { buildReport, type LawId } from "../src/report/build.js";
import { assertPublicUrl } from "../src/scanner/guard.js";

export const config = { maxDuration: 60 };

const cache = new Map<string, { at: number; body: string }>();
const ALL: LawId[] = ["GDPR", "CCPA", "LGPD", "CL21719"];

async function launch() {
  const { chromium: pw } = await import("playwright-core");
  if (process.env.CHROME_PATH) return pw.launch({ executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
  const sparticuz = (await import("@sparticuz/chromium")).default;
  return pw.launch({ executablePath: await sparticuz.executablePath(), args: sparticuz.args, headless: true });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const q = new URL(req.url ?? "/", "http://x").searchParams;
  const target = q.get("url") ?? "";
  const laws = (q.get("laws")?.split(",").filter((l) => ALL.includes(l as LawId)) as LawId[]) || ALL;
  res.setHeader("content-type", "application/json; charset=utf-8");
  try {
    const u = await assertPublicUrl(target);
    const key = u.origin + u.pathname + "|" + laws.join(",");
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 15 * 60_000) { res.setHeader("x-cache", "hit"); res.end(hit.body); return; }
    const browser = await launch();
    try {
      const raw = await scanSite(browser, u.toString(), { screenshot: false });
      if (raw.errors.some((x) => x.startsWith("load:")) && !raw.title && !raw.thirdPartyHosts.length)
        throw new Error("The site could not be opened from our scanner (it may block automated visits). No report was produced.");
      const body = JSON.stringify(buildReport(raw, laws.length ? laws : ALL));
      cache.set(key, { at: Date.now(), body });
      res.end(body);
    } finally { await browser.close(); }
  } catch (e: any) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: String(e?.message ?? e).split("\n")[0], debug: q.get("debug") ? String(e?.message ?? e).slice(0, 3000) : undefined }));
  }
}
