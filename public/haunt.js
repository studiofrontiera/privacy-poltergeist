// Haunting map: animates every company that received data as a ghost flying from the visitor to the company's country.
// Uses d3 + topojson (loaded in index.html) and the public world-atlas dataset.
(() => {
  const ISO_NUM = { US: 840, IE: 372, FR: 250, MT: 470, CN: 156, IL: 376, IN: 356, DE: 276, NL: 528, GB: 826, SE: 752, CA: 124, BR: 76, CL: 152, JP: 392, SG: 702, AU: 36, RU: 643, KR: 410, ES: 724, IT: 380, AR: 32, MX: 484, CO: 170, PE: 604, CH: 756, DK: 208, FI: 246, NO: 578, PL: 616, CZ: 203, AT: 40, BE: 56, PT: 620, LU: 442, UA: 804, TR: 792, AE: 784, ZA: 710, NZ: 554, HK: 344, TW: 158, LT: 440, EE: 233, CY: 196, GR: 300, RO: 642, HU: 348, BG: 100, UY: 858 };
  const LABEL = { "page-url": "pages", "page-title": "titles", "referrer": "referrer", "persistent-id": "your ID", "click-id": "ad click", "device": "device", "location": "location", "email": "e-mail", "email-hash": "e-mail hash", "phone": "phone", "phone-hash": "phone hash", "search-query": "searches", "ip-address": "IP", "session-replay": "clicks & typing" };
  const PRIORITY = ["email", "phone", "email-hash", "phone-hash", "session-replay", "location", "persistent-id", "click-id", "search-query", "page-url", "page-title", "device", "ip-address"];
  const GHOST_PATH = "M0-10C-6-10-9-6-9 0v10l3-3 3 3 3-3 3 3 3-3 3 3V0C9-6 6-10 0-10z";
  let world = null, audio = null, muted = false, timers = [];

  async function loadWorld() {
    if (world) return world;
    const topo = await fetch("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json").then((r) => r.json());
    world = topojson.feature(topo, topo.objects.countries);
    return world;
  }

  function whoosh(pre) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const t = audio.currentTime, len = 0.6;
      const buf = audio.createBuffer(1, audio.sampleRate * len, audio.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
      const src = audio.createBufferSource(); src.buffer = buf;
      const f = audio.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 3;
      f.frequency.setValueAtTime(pre ? 300 : 500, t); f.frequency.exponentialRampToValueAtTime(pre ? 1400 : 2200, t + len);
      const g = audio.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(f).connect(g).connect(audio.destination); src.start(t);
    } catch { /* audio is optional */ }
  }

  // Hand-picked points (lon, lat) so big countries are not pulled off by remote territories (Alaska, French Guiana...).
  const POINT = { US: [-97, 39], CA: [-96, 56], FR: [2.3, 46.6], CN: [104, 35], RU: [40, 56], NO: [9, 61], BR: [-51, -12], AU: [134, -25], CL: [-70.6, -33.4], IE: [-8, 53.3], MT: [14.4, 35.9], IL: [34.9, 31.5], IN: [78, 21], GB: [-1.5, 52.5], NL: [5.3, 52.2], DE: [10.4, 51.1], SG: [103.8, 1.35], JP: [138, 36], KR: [127.8, 36.5], ES: [-3.7, 40.4], IT: [12.5, 42.8], SE: [16, 62], DK: [9.5, 56], HK: [114.2, 22.3], TW: [121, 23.7], AE: [54, 24], NZ: [174, -41] };
  function centroidOf(iso2) {
    if (POINT[iso2]) return POINT[iso2];
    const n = ISO_NUM[iso2];
    if (!n || !world) return null;
    const f = world.features.find((x) => Number(x.id) === n);
    return f ? d3.geoCentroid(f) : null;
  }

  window.hauntUnlockAudio = () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} };

  window.haunt = async function haunt(r, el) {
    timers.forEach(clearTimeout); timers = [];
    el.innerHTML = '<div class="hm-cap" id="hm-cap">Summoning the map...</div>';
    try { await loadWorld(); } catch { el.innerHTML = ""; return; }
    const W = 1000, H = 520;
    const proj = d3.geoNaturalEarth1().fitExtent([[10, 10], [W - 10, H - 10]], world);
    const path = d3.geoPath(proj);
    el.innerHTML = "";
    const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("class", "hm-svg");
    svg.append("g").selectAll("path").data(world.features).join("path").attr("d", path).attr("class", "hm-land");
    const flows = (r.flows || []).slice().sort((a, b) => (a.phase === b.phase ? 0 : a.phase === "before-consent" ? -1 : 1));
    const v = r.visitor || {};
    let from = v.lat != null && v.lon != null ? [v.lon, v.lat] : centroidOf(v.country) || [-70.6, -33.4];
    const p0 = proj(from);
    const you = svg.append("g").attr("transform", `translate(${p0[0]},${p0[1]})`);
    you.append("circle").attr("r", 7).attr("class", "hm-you");
    you.append("circle").attr("r", 7).attr("class", "hm-you-ring");
    you.append("text").attr("y", 24).attr("text-anchor", "middle").attr("class", "hm-you-label").text("you");
    const cap = d3.select(el).append("div").attr("class", "hm-cap");
    const counter = d3.select(el).append("div").attr("class", "hm-counter");
    const seen = { companies: new Set(), countries: new Set(), data: new Set() };
    const updateCounter = () => counter.html(`<b>${seen.companies.size}</b> companies <b>${seen.countries.size}</b> countries <b>${seen.data.size}</b> kinds of personal data`);
    updateCounter();
    const byCountry = {}, placed = [];
    const step = Math.max(450, Math.min(900, 9000 / Math.max(1, flows.length)));
    let delay = 600, phaseShown = null;
    flows.forEach((f) => {
      const c = centroidOf(f.country);
      if (!c) return;
      const k = byCountry[f.country] = (byCountry[f.country] || 0) + 1;
      const base = proj(c);
      const angle = k * 2.4, rad = k === 1 ? 0 : 5 + 4 * Math.sqrt(k);
      const p1 = [base[0] + Math.cos(angle) * rad, base[1] + Math.sin(angle) * rad];
      // labels for one country are stacked in a column next to it, with a thin leader line
      const leftSide = base[0] > W - 260;
      const lx = base[0] + (leftSide ? -70 : 70);
      let ly = Math.max(90, Math.min(H - 60, base[1] - 70 + (k - 1) * 30));
      const box = (y) => ({ x0: leftSide ? lx - 170 : lx, x1: leftSide ? lx : lx + 170, y0: y - 12, y1: y + 16 });
      const hit = (b) => placed.some((q) => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0);
      for (let tries = 0; tries < 12 && hit(box(ly)); tries++) ly += 30;
      placed.push(box(ly));
      const pre = f.phase === "before-consent";
      const mid = [(p0[0] + p1[0]) / 2, Math.min(p0[1], p1[1]) - 60 - Math.abs(p1[0] - p0[0]) * 0.12];
      const d = `M${p0[0]},${p0[1]} Q${mid[0]},${mid[1]} ${p1[0]},${p1[1]}`;
      const data = f.data.slice().sort((a, b) => PRIORITY.indexOf(a) - PRIORITY.indexOf(b)).slice(0, 3).map((x) => LABEL[x] || x);
      timers.push(setTimeout(() => {
        if (phaseShown !== f.phase) { phaseShown = f.phase; cap.text(pre ? "Before you answered the cookie banner..." : "After you clicked \"Accept\"..."); }
        const trail = svg.append("path").attr("d", d).attr("class", "hm-trail " + (pre ? "pre" : "post"));
        const len = trail.node().getTotalLength();
        trail.attr("stroke-dasharray", `${len} ${len}`).attr("stroke-dashoffset", len).transition().duration(1400).ease(d3.easeCubicInOut).attr("stroke-dashoffset", 0);
        const g = svg.append("g").attr("class", "hm-ghost " + (pre ? "pre" : "post"));
        g.append("path").attr("d", GHOST_PATH);
        g.append("circle").attr("cx", -3).attr("cy", -2).attr("r", 1.6).attr("class", "eye");
        g.append("circle").attr("cx", 3).attr("cy", -2).attr("r", 1.6).attr("class", "eye");
        whoosh(pre);
        g.transition().duration(1400).ease(d3.easeCubicInOut).attrTween("transform", () => (t) => { const p = trail.node().getPointAtLength(t * len); return `translate(${p.x},${p.y}) scale(${1.4 - 0.4 * t})`; })
          .on("end", () => {
            g.transition().duration(500).style("opacity", 0).remove();
            svg.append("circle").attr("cx", p1[0]).attr("cy", p1[1]).attr("r", 4).attr("class", "hm-dot " + (pre ? "pre" : "post"));
            const right = !leftSide;
            svg.append("line").attr("x1", p1[0]).attr("y1", p1[1]).attr("x2", lx + (right ? -4 : 4)).attr("y2", ly - 4).attr("class", "hm-lead " + (pre ? "pre" : "post"));
            const lbl = svg.append("g").attr("transform", `translate(${lx},${ly})`).attr("class", "hm-label").style("opacity", 0);
            lbl.append("text").attr("text-anchor", right ? "start" : "end").attr("class", "hm-co").text(f.owner);
            lbl.append("text").attr("text-anchor", right ? "start" : "end").attr("y", 13).attr("class", "hm-data").text(data.join(" · "));
            lbl.transition().duration(400).style("opacity", 1);
            seen.companies.add(f.owner); seen.countries.add(f.country); f.data.forEach((x) => seen.data.add(x)); updateCounter();
          });
      }, delay));
      delay += step;
    });
    timers.push(setTimeout(() => cap.text(flows.length ? r.headline : "No data flows to known trackers on this visit."), delay + 1600));
  };

  window.hauntMute = (m) => { muted = m; };

  // Shareable 1200x630 card
  window.hauntCard = function hauntCard(r) {
    const c = document.createElement("canvas"); c.width = 1200; c.height = 630;
    const x = c.getContext("2d");
    const grd = x.createRadialGradient(600, -100, 50, 600, -100, 900); grd.addColorStop(0, "#2a1f4a"); grd.addColorStop(1, "#0b0a12");
    x.fillStyle = grd; x.fillRect(0, 0, 1200, 630);
    let host = ""; try { host = new URL(r.site.finalUrl).hostname.replace(/^www\./, ""); } catch {}
    x.fillStyle = "#a6ff7a"; x.font = "64px Creepster, cursive"; x.fillText("My digital shadow", 60, 110);
    x.fillStyle = "#9a93b8"; x.font = "28px Inter, sans-serif"; x.fillText("on " + host, 64, 155);
    const companies = [...new Set((r.flows || []).map((f) => f.owner))];
    const countries = [...new Set((r.flows || []).map((f) => f.country))];
    const kinds = new Set((r.flows || []).flatMap((f) => f.data));
    const pre = new Set((r.flows || []).filter((f) => f.phase === "before-consent").map((f) => f.owner)).size;
    const stats = [[companies.length, "companies got my data"], [pre, "before I said yes"], [countries.length, "countries"], [kinds.size, "kinds of personal data"]];
    stats.forEach(([n, l], i) => {
      const X = 60 + i * 280;
      x.fillStyle = "#ece8ff"; x.font = "bold 88px Inter, sans-serif"; x.fillText(String(n), X, 300);
      x.fillStyle = "#9a93b8"; x.font = "24px Inter, sans-serif"; x.fillText(l, X, 340);
    });
    x.fillStyle = "#cfc9ea"; x.font = "26px Inter, sans-serif";
    const list = companies.slice(0, 8).join("  ·  ") + (companies.length > 8 ? `  +${companies.length - 8}` : "");
    x.fillText(list, 60, 430, 1080);
    x.fillStyle = "#a6ff7a"; x.font = "bold 26px Inter, sans-serif"; x.fillText("privacypoltergeist.vercel.app", 60, 570);
    x.fillStyle = "#9a93b8"; x.font = "20px Inter, sans-serif"; x.fillText("One automated visit. Facts, not verdicts.", 60, 600);
    const a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = `digital-shadow-${host || "site"}.png`; a.click();
  };
})();
