/* Lok-Korridorkarte: Zustand, Karte, Routing, Varianten, Lok-Abgleich, Links.
   Erwartet window.RAIL_DATA, window.LOCO_DATA, window.COUNTRY_GEO, window.L. */
(function () {
  "use strict";
  const D = window.RAIL_DATA, GEO = window.COUNTRY_GEO, S = D.systems;
  const LOCOS = (window.LOCO_DATA && window.LOCO_DATA.locos) || [];

  const state = {
    start: null, end: null, transit: new Set(), manual: false, allowSpecial: false,
    routes: [], routeIdx: -1, colorMode: "none", loco: null,
    variants: {}, // iso -> { main: boolean, ids: Set<string> }
  };

  // ---------- Graph ----------
  const borderIndex = new Map();
  for (const b of D.borders) {
    borderIndex.set(b.a + "|" + b.b, b);
    borderIndex.set(b.b + "|" + b.a, b);
  }
  function border(a, b) { return borderIndex.get(a + "|" + b) || null; }
  const isSpecial = (b) => b.ferry || b.suspended || b.noThrough;
  function neighbours(c) {
    const out = [];
    for (const b of D.borders) {
      if (!state.allowSpecial && isSpecial(b)) continue;
      if (b.a === c) out.push(b.b); else if (b.b === c) out.push(b.a);
    }
    return out;
  }

  const centroid = {};
  for (const f of GEO.features) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    let best = null, bestArea = -1;
    for (const p of polys) {
      let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      for (const [x, y] of p[0]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      const area = (maxX - minX) * (maxY - minY);
      if (area > bestArea) { bestArea = area; best = [(minY + maxY) / 2, (minX + maxX) / 2]; }
    }
    centroid[f.id] = best;
  }
  function dist(a, b) {
    const [la1, lo1] = centroid[a], [la2, lo2] = centroid[b];
    const r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
  }

  function findRoutes(start, end) {
    const seen = new Map([[start, 0]]);
    const q = [start];
    while (q.length) {
      const c = q.shift();
      for (const n of neighbours(c)) if (!seen.has(n)) { seen.set(n, seen.get(c) + 1); q.push(n); }
    }
    if (!seen.has(end)) return [];
    const maxLen = seen.get(end) + 1;
    const routes = [];
    const path = [start];
    (function dfs(c) {
      if (routes.length > 400) return;
      if (c === end) { routes.push(path.slice()); return; }
      if (path.length - 1 >= maxLen) return;
      for (const n of neighbours(c)) {
        if (path.includes(n)) continue;
        path.push(n); dfs(n); path.pop();
      }
    })(start);
    for (const r of routes) {
      r.km = 0;
      for (let i = 1; i < r.length; i++) r.km += dist(r[i - 1], r[i]);
      r.special = r.some((c, i) => i > 0 && isSpecial(border(r[i - 1], c)));
      r.gaugeChanges = r.filter((c, i) => i > 0 && border(r[i - 1], c).gaugeChange).length;
    }
    routes.sort((x, y) => (x.length - y.length) || (x.gaugeChanges - y.gaugeChanges) || (x.km - y.km));
    return routes.slice(0, 5);
  }

  // ---------- Auswahl und Varianten ----------
  function selectedList() {
    if (state.manual) return [...state.transit];
    const l = [];
    if (state.start) l.push(state.start);
    if (state.routeIdx >= 0 && state.routes[state.routeIdx]) {
      const r = state.routes[state.routeIdx];
      for (const c of r) if (c !== state.start && c !== state.end && state.transit.has(c)) l.push(c);
    }
    for (const c of state.transit) if (!l.includes(c) && c !== state.end && c !== state.start) l.push(c);
    if (state.end && !l.includes(state.end)) l.push(state.end);
    return l;
  }
  function selectedSet() { return new Set(selectedList()); }

  function variantState(iso) {
    return state.variants[iso] || { main: true, ids: new Set() };
  }
  function activeVariants(iso) {
    const d = D.countries[iso], v = variantState(iso);
    return (d.variants || []).filter((x) => v.ids.has(x.id));
  }
  // Effektive Anforderungen eines Landes: Hauptnetz (falls aktiv) plus aktive Varianten.
  function effectiveReq(iso) {
    const d = D.countries[iso], v = variantState(iso);
    const gauge = [], power = [], atp = [];
    const push = (arr, items) => items.forEach((x) => { if (!arr.includes(x)) arr.push(x); });
    if (v.main) { push(gauge, d.gauge); push(power, d.power); push(atp, d.atp.required); }
    for (const x of activeVariants(iso)) { push(gauge, x.gauge || d.gauge); push(power, x.power); push(atp, x.atp); }
    return { gauge, power, atp, legacy: v.main ? d.atp.legacy : [], mainGauge: gauge[0] };
  }
  function toggleVariant(iso, id) {
    const d = D.countries[iso];
    const v = state.variants[iso] || (state.variants[iso] = { main: true, ids: new Set() });
    if (id === "main") {
      if (v.main && v.ids.size === 0) return; // mindestens eine Auswahl bleibt
      v.main = !v.main;
    } else {
      if (v.ids.has(id)) { if (!v.main && v.ids.size === 1) return; v.ids.delete(id); }
      else if ((d.variants || []).some((x) => x.id === id)) v.ids.add(id);
    }
    if (v.main && v.ids.size === 0) delete state.variants[iso];
  }

  // ---------- Auswertung ----------
  function aggregate(list) {
    const cs = list.map((c) => [c, D.countries[c]]).filter(([, d]) => d && d.rail !== false);
    const gauges = new Map(), powers = new Map(), atp = new Map(), legacy = new Map();
    const add = (m, k, c) => { if (!m.has(k)) m.set(k, []); m.get(k).push(c); };
    const mainGauges = new Set();
    for (const [c] of cs) {
      const e = effectiveReq(c);
      e.gauge.forEach((g) => add(gauges, g, c));
      e.power.forEach((p) => add(powers, p, c));
      e.atp.forEach((a) => add(atp, a, c));
      e.legacy.forEach((a) => add(legacy, a, c));
      if (e.mainGauge) mainGauges.add(e.mainGauge);
    }
    const borderNotes = [];
    if (!state.manual) {
      for (let i = 1; i < list.length; i++) {
        const b = border(list[i - 1], list[i]);
        const n1 = D.countries[list[i - 1]].name, n2 = D.countries[list[i]].name;
        if (!b) { borderNotes.push({ kind: "warn", text: `${n1} und ${n2} haben keinen direkten Schienen-Grenzübergang.` }); continue; }
        if (b.gaugeChange && mainGauges.size > 1) borderNotes.push({ kind: "warn", text: `Spurwechsel an der Grenze ${n1}–${n2} (${b.via}).` });
        if (b.ferry) borderNotes.push({ kind: "warn", text: `${n1}–${n2}: Zugfähre (${b.via}).` });
        if (b.suspended) borderNotes.push({ kind: "warn", text: `${n1}–${n2}: Grenzübergang ${b.via} derzeit ohne regulären Verkehr.` });
        if (b.noThrough) borderNotes.push({ kind: "warn", text: `${n1}–${n2}: kein Durchgangsverkehr ins Hauptnetz (${b.via}).` });
        if (b.note) borderNotes.push({ kind: "info", text: `${n1}–${n2}: ${b.note}` });
      }
    }
    return { cs, gauges, powers, atp, legacy, borderNotes, mainGauges, countries: cs.map(([c]) => c) };
  }

  function locoHint(powerIds) {
    const p = new Set(powerIds.filter((x) => x !== "diesel" && x !== "750V"));
    const has = (...ids) => ids.every((i) => p.has(i));
    if (p.size === 0) return null;
    if (p.size === 1) return `Einsystemlok (${S.power[[...p][0]].short}) reicht aus.`;
    if (has("15kV", "25kV") && p.size === 2) return "Zweisystem-Wechselstromlok (15 kV + 25 kV), z. B. Vectron AC oder TRAXX AC3.";
    if (has("15kV", "25kV", "3kV", "1.5kV")) return "Viersystemlok nötig, z. B. Vectron MS oder TRAXX MS3 (15 kV, 25 kV, 3 kV, 1,5 kV).";
    if (has("15kV", "25kV", "3kV") || has("15kV", "25kV", "1.5kV")) return "Mehrsystemlok mit drei Systemen nötig; marktübliche Viersystemloks (Vectron MS, TRAXX MS) decken das ab.";
    if (has("3kV", "25kV") && p.size === 2) return "Zweisystemlok 3 kV DC + 25 kV AC, z. B. Vectron MS (Variante) oder TRAXX MS.";
    if (has("1.5kV", "25kV") && p.size === 2) return "Zweisystemlok 1,5 kV DC + 25 kV AC.";
    return `Mehrsystemlok mit ${p.size} Systemen nötig.`;
  }

  // Lok-Abgleich: Stufe 0 passt, 1 nur Zulassung fehlt, 2 technisch nicht passend.
  function matchLoco(loco, req) {
    const missing = { gauge: [], power: [], diesel: false, atp: [], approvals: [] };
    for (const g of req.gauges) if (g !== loco.gauge) missing.gauge.push(g);
    for (const p of req.power) if (p === "750V") continue; else if (p === "diesel") { if (!loco.diesel) missing.diesel = true; } else if (!loco.power.includes(p)) missing.power.push(p);
    for (const f of req.families) if (!loco.atp.includes(f)) missing.atp.push(f);
    for (const c of req.countries) if (!loco.approvals.includes(c)) missing.approvals.push(c);
    const technical = missing.gauge.length || missing.power.length || missing.diesel || missing.atp.length;
    const tier = technical ? 2 : missing.approvals.length ? 1 : 0;
    return { loco, tier, missing };
  }
  function requirementsOf(A) {
    const families = new Set();
    for (const a of A.atp.keys()) { const f = S.atp[a].family; if (f !== "none") families.add(f); }
    return { gauges: [...A.mainGauges], power: [...A.powers.keys()], families: [...families], countries: A.countries };
  }
  function matchLocos(A) {
    const req = requirementsOf(A);
    return LOCOS.map((l) => matchLoco(l, req)).sort((x, y) => x.tier - y.tier || (y.loco.approvals.length - x.loco.approvals.length));
  }
  function locoFitForCountry(loco, iso) {
    const d = D.countries[iso];
    if (!d || d.rail === false) return 3;
    const e = effectiveReq(iso);
    const families = new Set(e.atp.map((a) => S.atp[a].family).filter((f) => f !== "none"));
    return matchLoco(loco, { gauges: [e.mainGauge], power: e.power, families: [...families], countries: [iso] }).tier;
  }

  // ---------- Links ----------
  let applyingHash = false;
  function buildHash() {
    const seg = [];
    const list = selectedList();
    if (list.length) seg.push((state.manual ? "m." : "") + list.join("-"));
    else if (state.manual) seg.push("m");
    if (state.allowSpecial) seg.push("s");
    for (const [iso, v] of Object.entries(state.variants)) {
      const parts = [];
      if (!v.main) parts.push("-main");
      parts.push(...v.ids);
      if (parts.length) seg.push("v." + iso + "." + parts.join("."));
    }
    if (state.colorMode === "loco" && state.loco) seg.push("l." + state.loco);
    else if (state.colorMode !== "none") seg.push("c." + state.colorMode);
    return seg.join("~");
  }
  function writeHash() {
    if (applyingHash) return;
    const h = buildHash();
    const url = h ? "#" + h : location.pathname + location.search;
    try { history.replaceState(null, "", url); } catch (e) { try { location.hash = h; } catch (e2) { /* ignore */ } }
    const field = $("linkField");
    if (field) field.value = location.href;
  }
  function readHash() {
    const raw = (location.hash || "").replace(/^#/, "");
    if (!raw) return false;
    const valid = (c) => D.countries[c] && D.countries[c].rail !== false;
    const next = { start: null, end: null, transit: new Set(), manual: false, allowSpecial: false, variants: {}, colorMode: "none", loco: null };
    let list = [];
    for (const seg of raw.split("~")) {
      if (!seg) continue;
      if (seg === "s") next.allowSpecial = true;
      else if (seg === "m") next.manual = true;
      else if (seg.startsWith("m.")) { next.manual = true; list = seg.slice(2).split("-").filter(valid); }
      else if (seg.startsWith("v.")) {
        const [, iso, ...parts] = seg.split(".");
        if (!valid(iso)) continue;
        const d = D.countries[iso], v = { main: true, ids: new Set() };
        for (const p of parts) { if (p === "-main") v.main = false; else if ((d.variants || []).some((x) => x.id === p)) v.ids.add(p); }
        if (!v.main && v.ids.size === 0) v.main = true;
        if (!v.main || v.ids.size) next.variants[iso] = v;
      }
      else if (seg.startsWith("l.")) { const id = seg.slice(2); if (LOCOS.some((l) => l.id === id)) { next.loco = id; next.colorMode = "loco"; } }
      else if (seg.startsWith("c.")) { const m = seg.slice(2); if (["gauge", "power", "atp"].includes(m)) next.colorMode = m; }
      else list = seg.split("-").filter(valid);
    }
    applyingHash = true;
    Object.assign(state, { manual: next.manual, allowSpecial: next.allowSpecial, variants: next.variants, colorMode: next.colorMode, loco: next.loco, routes: [], routeIdx: -1 });
    state.transit = new Set();
    if (next.manual) { state.start = state.end = null; state.transit = new Set(list); }
    else {
      state.start = list[0] || null; state.end = list.length > 1 ? list[list.length - 1] : null;
      if (state.start && state.end) {
        state.routes = findRoutes(state.start, state.end);
        const transit = list.slice(1, -1);
        state.transit = new Set(transit);
        state.routeIdx = state.routes.findIndex((r) => r.slice(1, -1).join("-") === transit.join("-"));
      }
    }
    $("chkManual").checked = state.manual;
    $("chkSpecial").checked = state.allowSpecial;
    $("colorMode").value = state.colorMode;
    const ls = $("locoSelect"); if (ls) ls.value = state.loco || "";
    applyingHash = false;
    return true;
  }

  // ---------- Rendering Panel ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const name = (c) => (D.countries[c] ? D.countries[c].name : c);
  const who = (cs) => `<span class="hint">(${cs.map(name).map(esc).join(", ")})</span>`;

  function renderPanel() {
    $("selStart").textContent = state.manual ? "(manueller Modus)" : (state.start ? name(state.start) : "Land auf der Karte anklicken");
    $("selEnd").textContent = state.manual ? "(manueller Modus)" : (state.end ? name(state.end) : (state.start ? "Zielland anklicken" : "–"));
    const transit = [...state.transit].filter((c) => c !== state.start && c !== state.end);
    $("selTransit").textContent = transit.length ? transit.map(name).join(", ") : "–";

    const rs = $("routesSection");
    if (!state.manual && state.start && state.end) {
      rs.hidden = false;
      const box = $("routes");
      if (!state.routes.length) {
        box.innerHTML = `<div class="warn">Keine Schienenverbindung zwischen ${esc(name(state.start))} und ${esc(name(state.end))} gefunden. Eventuell Zugfähren/ruhende Übergänge zulassen oder manuell wählen.</div>`;
      } else {
        box.innerHTML = state.routes.map((r, i) => {
          const meta = [`${r.length - 1} Grenzübergänge`, `${Math.round(r.km)} km Luftlinie über Landesmitten`];
          if (r.gaugeChanges) meta.push(`${r.gaugeChanges}× Spurwechsel`);
          if (r.special) meta.push("Fähre/ruhend");
          return `<label class="route ${i === state.routeIdx ? "active" : ""}"><input type="radio" name="route" value="${i}" ${i === state.routeIdx ? "checked" : ""}> <span class="chain">${r.map(name).map(esc).join(" → ")}</span><div class="meta">${meta.join(" · ")}</div></label>`;
        }).join("");
        box.querySelectorAll("input[name=route]").forEach((el) => el.addEventListener("change", () => chooseRoute(+el.value)));
      }
    } else rs.hidden = true;

    const list = selectedList();
    const res = $("resultSection");
    if (list.length < (state.manual ? 1 : 2)) { res.hidden = true; refreshStyles(); writeHash(); return; }
    res.hidden = false;
    const A = aggregate(list);
    let h = "";

    h += `<div class="box"><div class="title">Spurweite</div>`;
    h += [...A.gauges].map(([g, cs]) => `<div><span class="pill strong">${esc(S.gauge[g].label)}</span> ${who(cs)}</div>`).join("");
    if (A.mainGauges.size > 1) h += `<div class="warn">Mehr als eine Netz-Spurweite im Korridor: Lok kann nicht durchfahren, Spurwechsel bzw. Lokwechsel nötig (Ausnahme: Umspurtechnik oder Normalspur-Sonderstrecken, siehe Netzvarianten der Länder).</div>`;
    else if (A.mainGauges.size === 1) h += `<div class="ok">Durchgehend ${esc(S.gauge[[...A.mainGauges][0]].label)}.</div>`;
    h += `</div>`;

    h += `<div class="box"><div class="title">Stromsysteme</div>`;
    h += [...A.powers].map(([p, cs]) => `<div><span class="pill strong">${esc(S.power[p].label)}</span> ${who(cs)}</div>`).join("");
    const hint = locoHint([...A.powers.keys()]);
    if (hint) h += `<div class="ok">${esc(hint)}</div>`;
    if (A.powers.has("diesel")) h += `<div class="warn">Mindestens ein Land ist überwiegend nicht elektrifiziert: Diesellok oder Lokwechsel einplanen.</div>`;
    h += `</div>`;

    h += `<div class="box"><div class="title">Zugbeeinflussung</div>`;
    const etcsCs = new Set();
    const classB = [];
    for (const [a, cs] of A.atp) {
      if (S.atp[a].cls === "ETCS") cs.forEach((c) => etcsCs.add(c));
      else if (a !== "none") classB.push([a, cs]);
    }
    if (etcsCs.size) h += `<div><span class="pill strong">ETCS (Baseline 3)</span> ${who([...etcsCs])}</div>`;
    h += classB.map(([a, cs]) => `<div><span class="pill strong">${esc(S.atp[a].label)}</span> ${who(cs)}</div>`).join("");
    const fams = new Map();
    for (const [a, cs] of A.atp) { const f = S.atp[a].family; if (f === "ETCS" || f === "none") continue; if (!fams.has(f)) fams.set(f, new Set()); cs.forEach((c) => fams.get(f).add(c)); }
    for (const [f, cs] of fams) if (cs.size > 1) h += `<div class="hint">${esc(f)}-Familie: ein Fahrzeuggerät deckt meist ${[...cs].map(name).map(esc).join(", ")} ab (Zulassung je Land nötig).</div>`;
    if (A.legacy.size) h += `<div class="hint">Zusätzlich vorhanden, nicht zwingend: ${[...A.legacy].map(([a, cs]) => `${esc(S.atp[a].label)} (${cs.map(name).map(esc).join(", ")})`).join("; ")}</div>`;
    const n = etcsCs.size + classB.length;
    if (n > 2) h += `<div class="warn">${n} Zugsicherungssysteme nötig; in der Praxis ETCS-Fahrzeuggerät mit STM-Modulen für die Class-B-Systeme.</div>`;
    h += `</div>`;

    if (A.borderNotes.length) {
      h += `<div class="box"><div class="title">Grenzübergänge</div>`;
      h += A.borderNotes.map((b) => `<div class="${b.kind === "warn" ? "warn" : "hint"}">${esc(b.text)}</div>`).join("");
      h += `</div>`;
    }
    $("result").innerHTML = h;

    // Loks
    const tiers = ["passt", "technisch passend, Zulassung fehlt", "nicht passend"];
    const matches = matchLocos(A);
    $("locos").innerHTML = matches.map((m) => {
      const miss = [];
      m.missing.gauge.forEach((g) => miss.push(`Spurweite ${S.gauge[g].label}`));
      m.missing.power.forEach((p) => miss.push(S.power[p].short));
      if (m.missing.diesel) miss.push("Diesel");
      m.missing.atp.forEach((f) => miss.push(f));
      if (m.missing.approvals.length) miss.push("Zulassung: " + m.missing.approvals.map(name).join(", "));
      return `<div class="loco tier${m.tier}"><div class="name">${esc(m.loco.name)} <span class="tag">${tiers[m.tier]}</span></div>
        <div class="hint">${esc(m.loco.kind)} · ${m.loco.power.map((p) => S.power[p].short).join(", ")}${m.loco.diesel ? (m.loco.power.length ? " + Diesel" : "Diesel") : ""}</div>
        ${miss.length ? `<div class="miss">Fehlt: ${miss.map(esc).join(" · ")}</div>` : ""}</div>`;
    }).join("") + `<p class="hint">Typische Zulassungen der Baureihe, abhängig von Ausrüstungsvariante und Flotte. Stand ${esc(window.LOCO_DATA ? window.LOCO_DATA.stand : "")}.</p>`;

    // Länder mit Varianten
    $("countries").innerHTML = A.cs.map(([c, d]) => {
      const v = variantState(c);
      const atpTxt = d.atp.required.map((a) => S.atp[a].label).join(" + ");
      const legacyTxt = d.atp.legacy.length ? ` (dazu ${d.atp.legacy.map((a) => S.atp[a].label).join(", ")})` : "";
      let variants = "";
      if (d.variants && d.variants.length) {
        variants = `<div class="variants"><label><input type="checkbox" data-iso="${c}" data-vid="main" ${v.main ? "checked" : ""}> <span><b>Hauptnetz</b>: ${esc(d.power.map((p) => S.power[p].short).join("/"))}, ${esc(atpTxt)}</span></label>` +
          d.variants.map((x) => `<label><input type="checkbox" data-iso="${c}" data-vid="${x.id}" ${v.ids.has(x.id) ? "checked" : ""}> <span><b>${esc(x.label)}</b>: ${esc((x.gauge && x.gauge[0] !== d.gauge[0] ? S.gauge[x.gauge[0]].label + ", " : "") + x.power.map((p) => S.power[p].short).join("/"))}, ${esc(x.atp.map((a) => S.atp[a].label).join(" + "))} <span class="hint">${esc(x.note)}</span></span></label>`).join("") + `</div>`;
      }
      return `<div class="country"><div class="name">${esc(d.name)} <span class="hint">· ${esc(d.im || "")}</span></div>
        <div><span class="pill">${d.gauge.map((g) => esc(S.gauge[g].label)).join("</span><span class='pill'>")}</span>
        <span class="pill">${d.power.map((p) => esc(S.power[p].short)).join("</span><span class='pill'>")}</span>
        <span class="pill">${esc(atpTxt)}${esc(legacyTxt)}</span> <span class="pill">ETCS: ${esc(d.etcs)}</span></div>
        ${variants}
        <ul>${d.notes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        <div class="sources">${d.sources.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(new URL(u).hostname.replace(/^www\./, ""))}</a>`).join("")}</div></div>`;
    }).join("");
    refreshStyles();
    writeHash();
  }

  // ---------- Karte ----------
  const map = L.map("map", { zoomSnap: 0.5, minZoom: 3, maxZoom: 9 }).setView([52, 14], 4);
  const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende',
    opacity: 0.6,
    errorTileUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  }).addTo(map);
  let tileOk = 0, tileErr = 0;
  tiles.on("tileload", () => { tileOk++; });
  tiles.on("tileerror", () => { tileErr++; if (!tileOk && tileErr >= 4 && map.hasLayer(tiles)) map.removeLayer(tiles); });

  const famColors = { Indusi: "#e15759", ATB: "#76b7b2", TBL: "#9c755f", KVB: "#b07aa1", SCMT: "#59a14f", ASFA: "#f28e2b", EBICAB: "#edc948", ZUB: "#ff9da7", SHP: "#4e79a7", LS: "#86bcb6", EVM: "#d37295", AWS: "#79706e", CAWS: "#bab0ac", ALSN: "#a0cbe8", ETCS: "#2f6fed", none: "#c7c7c7", LZB: "#888" };
  const locoColors = ["#2e9e5b", "#e8b13a", "#b8bcc4", "#b8bcc4"];
  function atpFamily(d) {
    const b = d.atp.required.find((a) => S.atp[a].cls === "B");
    return b ? S.atp[b].family : S.atp[d.atp.required[0]].family;
  }
  function atpColor(d) { return famColors[atpFamily(d)] || "#888"; }
  function currentLoco() { return LOCOS.find((l) => l.id === state.loco) || null; }
  function baseColor(iso) {
    const d = D.countries[iso];
    if (!d || d.rail === false) return "#b8bcc4";
    if (state.colorMode === "gauge") return S.gauge[d.gauge[0]].color;
    if (state.colorMode === "power") return S.power[d.power[0]].color;
    if (state.colorMode === "atp") return atpColor(d);
    if (state.colorMode === "loco") { const l = currentLoco(); return l ? locoColors[locoFitForCountry(l, iso)] : "#8a93a3"; }
    return "#8a93a3";
  }
  function styleFor(f) {
    const iso = f.id, sel = selectedSet();
    const d = D.countries[iso];
    const st = { weight: 1, color: "#ffffff", fillOpacity: 0.55, fillColor: baseColor(iso) };
    if (!d || d.rail === false) { st.fillOpacity = 0.35; return st; }
    if (!state.manual && iso === state.start) Object.assign(st, { fillColor: "#2e9e5b", fillOpacity: 0.8, weight: 2.5, color: "#1f6b3a" });
    else if (!state.manual && iso === state.end) Object.assign(st, { fillColor: "#d7433b", fillOpacity: 0.8, weight: 2.5, color: "#8e2a24" });
    else if (sel.has(iso)) Object.assign(st, { fillColor: "#3b82f6", fillOpacity: 0.75, weight: 2.5, color: "#1e4fa8" });
    else if (sel.size && state.colorMode === "none") st.fillOpacity = 0.3;
    if (state.colorMode === "loco" && sel.has(iso)) Object.assign(st, { fillColor: baseColor(iso), fillOpacity: 0.75 });
    return st;
  }
  let geoLayer;
  function refreshStyles() { if (geoLayer) geoLayer.setStyle(styleFor); }

  function tooltipHtml(iso) {
    const d = D.countries[iso];
    if (!d) return esc(iso);
    if (d.rail === false) return `<b>${esc(d.name)}</b><br>kein Eisenbahnnetz`;
    return `<b>${esc(d.name)}</b><br>${d.gauge.map((g) => S.gauge[g].label).join(" / ")}<br>${d.power.map((p) => S.power[p].short).join(" / ")}<br>${d.atp.required.map((a) => S.atp[a].label).join(" + ")}`;
  }

  geoLayer = L.geoJSON(GEO, {
    style: styleFor,
    onEachFeature: (f, layer) => {
      layer.bindTooltip(tooltipHtml(f.id), { sticky: true });
      layer.on("click", () => onCountryClick(f.id));
      layer.on("mouseover", () => { const d = D.countries[f.id]; if (d && d.rail !== false) layer.setStyle({ weight: 3 }); layer.bringToFront(); });
      layer.on("mouseout", () => layer.setStyle(styleFor(f)));
    },
  }).addTo(map);
  map.fitBounds([[34, -11], [71, 42]], { animate: false });

  const legend = L.control({ position: "topright" });
  legend.onAdd = () => {
    const div = L.DomUtil.create("div", "legend");
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    const locoOpts = LOCOS.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join("");
    div.innerHTML = `<select id="colorMode"><option value="none">Einfärbung: keine</option><option value="gauge">Einfärbung: Spurweite</option><option value="power">Einfärbung: Hauptstromsystem</option><option value="atp">Einfärbung: Zugbeeinflussung</option><option value="loco">Einfärbung: Lokomotive</option></select>
      <select id="locoSelect" hidden><option value="">Lok wählen…</option>${locoOpts}</select><div id="legendItems"></div>`;
    return div;
  };
  legend.addTo(map);
  $("colorMode").addEventListener("change", (e) => { state.colorMode = e.target.value; renderLegend(); refreshStyles(); writeHash(); });
  $("locoSelect").addEventListener("change", (e) => { state.loco = e.target.value || null; renderLegend(); refreshStyles(); writeHash(); });
  function renderLegend() {
    const el = $("legendItems");
    $("locoSelect").hidden = state.colorMode !== "loco";
    let items = [];
    if (state.colorMode === "gauge") items = Object.values(S.gauge).map((g) => [g.color, g.label]);
    if (state.colorMode === "power") items = Object.values(S.power).map((p) => [p.color, p.label]);
    if (state.colorMode === "atp") {
      const used = new Map();
      for (const d of Object.values(D.countries)) if (d.rail !== false) used.set(atpFamily(d), atpColor(d));
      items = [...used].map(([f, c]) => [c, f === "none" ? "keine" : f]);
    }
    if (state.colorMode === "loco") {
      const l = currentLoco();
      items = l ? [[locoColors[0], "zugelassen"], [locoColors[1], "technisch möglich, keine Zulassung"], [locoColors[2], "Spurweite, Strom oder Zugsicherung passt nicht"]] : [];
    }
    el.innerHTML = items.map(([c, l]) => `<div class="item"><span class="sw" style="background:${c}"></span>${esc(l)}</div>`).join("");
    if (state.colorMode === "loco" && currentLoco()) el.innerHTML += `<div class="hint" style="margin-top:6px">${esc(currentLoco().note)}</div>`;
  }

  // ---------- Interaktion ----------
  function onCountryClick(iso) {
    const d = D.countries[iso];
    if (!d || d.rail === false) return;
    if (state.manual) {
      if (state.transit.has(iso)) { state.transit.delete(iso); delete state.variants[iso]; } else state.transit.add(iso);
      renderPanel(); return;
    }
    if (iso === state.start) { state.start = null; state.transit.clear(); state.routes = []; state.routeIdx = -1; state.variants = {}; }
    else if (iso === state.end) { state.end = null; state.transit.clear(); state.routes = []; state.routeIdx = -1; state.variants = {}; }
    else if (!state.start) state.start = iso;
    else if (!state.end) { state.end = iso; computeRoutes(); }
    else if (state.transit.has(iso)) { state.transit.delete(iso); delete state.variants[iso]; }
    else state.transit.add(iso);
    renderPanel();
  }
  function computeRoutes() {
    state.routes = findRoutes(state.start, state.end);
    state.transit.clear();
    state.routeIdx = state.routes.length ? 0 : -1;
    if (state.routeIdx === 0) chooseRoute(0, true);
  }
  function chooseRoute(i, silent) {
    state.routeIdx = i;
    state.transit = new Set(state.routes[i].slice(1, -1));
    if (!silent) renderPanel();
  }
  function reset() { state.start = state.end = null; state.transit.clear(); state.routes = []; state.routeIdx = -1; state.variants = {}; renderPanel(); }
  $("btnReset").addEventListener("click", reset);
  $("chkManual").addEventListener("change", (e) => {
    state.manual = e.target.checked;
    if (state.manual) { state.transit = selectedSet(); state.routes = []; state.routeIdx = -1; }
    else { state.start = state.end = null; state.transit.clear(); state.variants = {}; }
    renderPanel();
  });
  $("chkSpecial").addEventListener("change", (e) => { state.allowSpecial = e.target.checked; if (state.start && state.end && !state.manual) computeRoutes(); renderPanel(); });
  $("countries").addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("input[data-iso]")) { toggleVariant(t.dataset.iso, t.dataset.vid); renderPanel(); }
  });
  $("btnLink").addEventListener("click", () => {
    const url = location.href, field = $("linkField"), btn = $("btnLink");
    const done = () => { btn.textContent = "Link kopiert"; setTimeout(() => { btn.textContent = "Link kopieren"; }, 1500); };
    const fallback = () => { field.hidden = false; field.value = url; field.select(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, fallback); else fallback();
  });
  $("stand").textContent = D.stand;
  window.addEventListener("hashchange", () => { if (readHash()) { renderLegend(); renderPanel(); } });

  readHash();
  renderLegend();
  renderPanel();

  // Für Tests
  window.__railmap = { state, map, findRoutes, aggregate, selectedList, onCountryClick, toggleVariant, matchLocos, effectiveReq, buildHash, readHash, renderPanel };
})();
