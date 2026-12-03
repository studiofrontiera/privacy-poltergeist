import type { IncomingMessage, ServerResponse } from "node:http";
import { scanSite } from "../src/scanner/scan.js";
import { buildReport, type LawId } from "../src/report/build.js";
import { assertPublicUrl } from "../src/scanner/guard.js";
import { pickLaws } from "../src/report/jurisdiction.js";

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
  const manual = (q.get("laws") ?? "").split(",").filter((l) => ALL.includes(l as LawId)) as LawId[];
  const h = (k: string) => { const v = req.headers[k]; return Array.isArray(v) ? v[0] : v; };
  const visitorCountry = q.get("country") || h("x-vercel-ip-country");
  const visitorRegion = h("x-vercel-ip-country-region");
  const lat = Number(h("x-vercel-ip-latitude")), lon = Number(h("x-vercel-ip-longitude"));
  // Rounded to ~10 km: enough to draw "you" on a world map, not a precise location. Never stored.
  const visitor = { country: visitorCountry || null, lat: Number.isFinite(lat) && lat ? Math.round(lat * 10) / 10 : null, lon: Number.isFinite(lon) && lon ? Math.round(lon * 10) / 10 : null };
  const withVisitor = (body: string) => body.replace(/}\s*$/, `,"visitor":${JSON.stringify(visitor)}}`);
  res.setHeader("content-type", "application/json; charset=utf-8");
  try {
    const u = await assertPublicUrl(target);
    const auto = pickLaws({ visitorCountry, visitorRegion, siteHost: u.hostname });
    const laws = manual.length ? manual : auto.laws;
    const jurisdiction = manual.length ? { laws, reasons: ["chosen manually"] } : auto;
    const key = u.origin + u.pathname + "|" + laws.join(",");
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 15 * 60_000) { res.setHeader("x-cache", "hit"); res.end(withVisitor(hit.body)); return; }
    const browser = await launch();
    try {
      const t0 = Date.now();
      const raw = await Promise.race([
        scanSite(browser, u.toString(), { screenshot: false }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("This site took too long to analyse (over 50 seconds). Please try again; heavy sites sometimes need a second attempt.")), 50_000)),
      ]);
      console.log("[pp] scan done", u.hostname, Date.now() - t0, "ms", raw.errors.join(" | "));
      if (raw.errors.some((x) => x.startsWith("load:")) && !raw.title && !raw.thirdPartyHosts.length)
        throw new Error("The site could not be opened from our scanner (it may block automated visits). No report was produced.");
      const body = JSON.stringify({ ...buildReport(raw, laws), jurisdiction });
      cache.set(key, { at: Date.now(), body });
      res.end(withVisitor(body));
    } finally { await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]); }
  } catch (e: any) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: String(e?.message ?? e).split("\n")[0], debug: q.get("debug") ? String(e?.message ?? e).slice(0, 3000) : undefined }));
  }
}
