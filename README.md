# 👻 Privacy Poltergeist

**Paste any website. See who is secretly collecting your data, and whether the privacy policy tells the truth.**

Privacy Poltergeist visits a site like a first-time guest, twice: once without consenting and once after clicking "Accept".
It records every tracker, where its servers are, then reads the privacy policy and compares the **promises** with the **reality**.
Each problem appears as a ghost in a haunted house:

| Ghost | What it means |
| --- | --- |
| The Lurker | An ad/analytics tracker fires before you click "Accept" |
| The Watcher | Session recording (every click and scroll) before consent |
| The Wanderer | Data flows to other countries with no international-transfer notice |
| The Phantom Recipient | A company receives your data but the policy never names it |
| The Liar | The policy promises the opposite ("we don't sell", "only essential cookies", "stored only in the EU") |
| The Mimic | A consent checkbox is ticked for you |
| The Silence | No policy, no rights section, no contact, no "Do Not Sell" link |
| The One-Way Door / Absent Gatekeeper | No reject button, or no banner at all |

Owner mode maps every ghost to **EU GDPR, California CCPA/CPRA, Brazil LGPD and Chile Ley 21.719** and gives a one-line fix.

> Automated check, not legal advice.

## Try it
- Live app: https://privacypoltergeist.vercel.app (demo: https://privacypoltergeist.vercel.app/haunted-shop/)
- Offline demo: open the app and click **"Open the haunted demo shop report"**. The demo shop (`public/haunted-shop/`) is a fictional store that deliberately makes common mistakes.

## How it works
1. **Two-pass browser visit** (Playwright + Chromium): fresh context, capture requests/cookies, find the consent banner (EN/ES/PT/DE/FR/IT, also inside iframes), click Accept, capture again.
2. **Tracker identification**: `src/data/trackers.json` maps domains to owner, purpose and HQ country; GeoIP gives the server country.
3. **Policy reader** (`src/policy/analyze.ts`): finds the policy, extracts testable promises with quoted evidence (EN/ES/PT).
4. **Ghost rules** (`src/report/build.ts`): compares facts with promises, scores 0-100, cites law articles from `src/data/laws.json`.
5. **Haunted-house UI** (`public/index.html`): visitor view, owner mode, tracker table, policy-vs-reality table, share link.

## Run locally
```bash
npm install
npm test
CHROME_PATH=/path/to/chrome npm run scan -- https://example.com out.json
npx vercel dev   # app + /api/scan
```

## Built with Kiro
See [`KIRO.md`](KIRO.md) for how specs, steering, hooks and MCP were used. Everything lives in [`.kiro/`](.kiro).

## License
MIT
