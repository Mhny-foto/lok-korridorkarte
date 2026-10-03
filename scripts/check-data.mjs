// Prüft Datensatz und Routing ohne Browser. Aufruf: node scripts/check-data.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const win = { document: null };
vm.runInNewContext(readFileSync(join(root, "data/rail.js"), "utf8"), { window: win });
vm.runInNewContext(readFileSync(join(root, "data/countries.js"), "utf8"), { window: win });
vm.runInNewContext(readFileSync(join(root, "data/locos.js"), "utf8"), { window: win });
const D = win.RAIL_DATA, GEO = win.COUNTRY_GEO, LOCOS = win.LOCO_DATA.locos;

let errors = 0;
const fail = (m) => { errors++; console.error("FEHLER:", m); };

// 1) Länder referenzieren bekannte Systeme
for (const [iso, d] of Object.entries(D.countries)) {
  if (d.rail === false) continue;
  for (const g of d.gauge) if (!D.systems.gauge[g]) fail(`${iso}: unbekannte Spurweite ${g}`);
  for (const p of d.power) if (!D.systems.power[p]) fail(`${iso}: unbekanntes Stromsystem ${p}`);
  for (const a of [...d.atp.required, ...d.atp.legacy]) if (!D.systems.atp[a]) fail(`${iso}: unbekannte Zugbeeinflussung ${a}`);
  if (!d.atp.required.length) fail(`${iso}: keine Zugbeeinflussung angegeben`);
  if (!d.notes || !d.sources || !d.sources.length) fail(`${iso}: notes/sources fehlen`);
  for (const u of d.sources) try { new URL(u); } catch { fail(`${iso}: ungültige Quelle ${u}`); }
  const vids = new Set();
  for (const v of d.variants || []) {
    if (!v.id || vids.has(v.id) || /[^a-z0-9]/.test(v.id)) fail(`${iso}: Varianten-ID ${v.id} fehlt, doppelt oder enthält ungültige Zeichen`);
    vids.add(v.id);
    if (!v.label || !v.note) fail(`${iso}/${v.id}: label/note fehlen`);
    for (const g of v.gauge || []) if (!D.systems.gauge[g]) fail(`${iso}/${v.id}: unbekannte Spurweite ${g}`);
    for (const p of v.power || []) if (!D.systems.power[p]) fail(`${iso}/${v.id}: unbekanntes Stromsystem ${p}`);
    for (const a of v.atp || []) if (!D.systems.atp[a]) fail(`${iso}/${v.id}: unbekannte Zugbeeinflussung ${a}`);
    if (!(v.power || []).length || !(v.atp || []).length) fail(`${iso}/${v.id}: power/atp fehlen`);
  }
}
// 1b) Loks
const families = new Set(Object.values(D.systems.atp).map((a) => a.family));
const locoIds = new Set();
for (const l of LOCOS) {
  if (!l.id || locoIds.has(l.id) || /[^a-z0-9-]/.test(l.id)) fail(`Lok ${l.id}: ID fehlt, doppelt oder ungültig`);
  locoIds.add(l.id);
  if (!D.systems.gauge[l.gauge]) fail(`Lok ${l.id}: unbekannte Spurweite ${l.gauge}`);
  for (const p of l.power) if (!D.systems.power[p] || p === "diesel") fail(`Lok ${l.id}: ungültiges Stromsystem ${p}`);
  if (!l.power.length && !l.diesel) fail(`Lok ${l.id}: weder Strom noch Diesel`);
  for (const f of l.atp) if (!families.has(f)) fail(`Lok ${l.id}: unbekannte Zugsicherungs-Familie ${f}`);
  for (const c of l.approvals) if (!D.countries[c] || D.countries[c].rail === false) fail(`Lok ${l.id}: Zulassung für unbekanntes Land ${c}`);
  if (!l.name || !l.note || !(l.sources || []).length) fail(`Lok ${l.id}: name/note/sources fehlen`);
}
// 2) Grenzen verweisen auf vorhandene Länder, keine Duplikate, Bahn-Länder nur
const seen = new Set();
for (const b of D.borders) {
  for (const c of [b.a, b.b]) {
    if (!D.countries[c]) fail(`Grenze ${b.a}-${b.b}: unbekanntes Land ${c}`);
    else if (D.countries[c].rail === false) fail(`Grenze ${b.a}-${b.b}: ${c} hat kein Bahnnetz`);
  }
  const k = [b.a, b.b].sort().join("|");
  if (seen.has(k)) fail(`Grenze ${k} doppelt`);
  seen.add(k);
  const ga = D.countries[b.a]?.gauge?.[0], gb = D.countries[b.b]?.gauge?.[0];
  if (ga && gb && ga !== gb && !b.gaugeChange && !b.note) fail(`Grenze ${k}: Spurweiten ${ga}/${gb} verschieden, aber kein gaugeChange`);
}
// 3) Jedes Land hat Geometrie und umgekehrt
const geoIds = new Set(GEO.features.map((f) => f.id));
for (const iso of Object.keys(D.countries)) if (!geoIds.has(iso)) fail(`${iso}: keine Geometrie`);
for (const id of geoIds) if (!D.countries[id]) fail(`${id}: Geometrie ohne Datensatz`);
// 4) Jedes Bahn-Land außer Inseln hat mindestens eine Grenze
for (const [iso, d] of Object.entries(D.countries)) {
  if (d.rail === false) continue;
  if (!D.borders.some((b) => b.a === iso || b.b === iso)) fail(`${iso}: keine Grenzübergänge`);
}

// 5) Routing wie in app.js (kopierte Kernlogik, bewusst ohne Browser)
function makeRouter(allowSpecial) {
  const idx = new Map();
  for (const b of D.borders) { idx.set(b.a + "|" + b.b, b); idx.set(b.b + "|" + b.a, b); }
  const nb = (c) => D.borders.filter((b) => (allowSpecial || !(b.ferry || b.suspended || b.noThrough)) && (b.a === c || b.b === c)).map((b) => (b.a === c ? b.b : b.a));
  return (start, end) => {
    const seen = new Map([[start, 0]]), q = [start];
    while (q.length) { const c = q.shift(); for (const n of nb(c)) if (!seen.has(n)) { seen.set(n, seen.get(c) + 1); q.push(n); } }
    if (!seen.has(end)) return [];
    const maxLen = seen.get(end) + 1, routes = [], path = [start];
    (function dfs(c) {
      if (c === end) { routes.push(path.slice()); return; }
      if (path.length - 1 >= maxLen) return;
      for (const n of nb(c)) { if (path.includes(n)) continue; path.push(n); dfs(n); path.pop(); }
    })(start);
    for (const r of routes) r.gaugeChanges = r.filter((c, i) => i > 0 && idx.get(r[i - 1] + "|" + c).gaugeChange).length;
    routes.sort((x, y) => (x.length - y.length) || (x.gaugeChanges - y.gaugeChanges));
    return routes;
  };
}
const route = makeRouter(false), routeAll = makeRouter(true);
const expect = (cond, msg) => { if (!cond) fail(msg); else console.log("ok:", msg); };

const chnl = route("CH", "NL");
expect(chnl.length && chnl[0].join("-") === "CH-DE-NL", "CH→NL kürzeste Route CH-DE-NL");
expect(chnl.some((r) => r.join("-") === "CH-FR-BE-NL"), "CH→NL Alternative über FR-BE");
const esfr = route("ES", "FR");
expect(esfr[0].join("-") === "ES-FR" && esfr[0].gaugeChanges === 1, "ES→FR direkte Grenze mit Spurwechsel");
const dese = route("DE", "SE");
expect(dese[0].join("-") === "DE-DK-SE", "DE→SE ohne Fähre über DK");
expect(routeAll("DE", "SE")[0].join("-") === "DE-SE", "DE→SE mit Fähre direkt");
expect(route("GB", "DE")[0].join("-") === "GB-FR-BE-DE" || route("GB", "DE")[0].join("-") === "GB-FR-DE", "GB→DE über den Kanaltunnel");
expect(route("IE", "DE").length === 0, "IE→DE keine durchgehende Schienenverbindung");
expect(routeAll("IE", "DE").length > 0 && routeAll("IE", "DE")[0][1] === "GB", "IE→DE mit Sonderübergängen über GB");
expect(route("FI", "RU")[0].length - 1 >= 5, "FI→RU ohne ruhende Übergänge nur weiträumig über SE");
expect(routeAll("FI", "RU")[0].join("-") === "FI-RU", "FI→RU mit ruhenden Übergängen direkt");
expect(route("PT", "PL")[0].length - 1 === 4, "PT→PL vier Grenzübergänge (PT-ES-FR-DE-PL)");

// 6) Lok-Abgleich (Kernlogik wie app.js matchLoco, Hauptnetz je Land)
function requirements(countries) {
  const gauges = new Set(), power = new Set(), fams = new Set();
  for (const c of countries) {
    const d = D.countries[c];
    gauges.add(d.gauge[0]); d.power.forEach((p) => power.add(p));
    d.atp.required.forEach((a) => { const f = D.systems.atp[a].family; if (f !== "none") fams.add(f); });
  }
  return { gauges: [...gauges], power: [...power], families: [...fams], countries };
}
function tier(locoId, countries) {
  const l = LOCOS.find((x) => x.id === locoId), r = requirements(countries);
  const technical = r.gauges.some((g) => g !== l.gauge) || r.power.some((p) => p !== "750V" && p !== "diesel" && !l.power.includes(p)) ||
    (r.power.includes("diesel") && !l.diesel) || r.families.some((f) => !l.atp.includes(f));
  return technical ? 2 : countries.some((c) => !l.approvals.includes(c)) ? 1 : 0;
}
expect(tier("vectron-ms", ["CH", "DE", "NL"]) === 0, "CH-DE-NL: Vectron MS passt");
expect(tier("traxx-ms3", ["CH", "DE", "NL"]) === 0, "CH-DE-NL: TRAXX MS3 passt");
expect(tier("dragon2", ["CH", "DE", "NL"]) === 2, "CH-DE-NL: Dragon 2 technisch nicht passend");
expect(tier("vectron-ac", ["CH", "DE", "NL"]) === 2, "CH-DE-NL: Vectron AC fehlt 1,5 kV");
expect(tier("euro6000", ["ES", "PT"]) === 0, "ES-PT: Euro 6000 passt");
expect(tier("vectron-ms", ["ES", "PT"]) === 2, "ES-PT: Vectron MS falsche Spurweite");
expect(tier("vectron-ms", ["DE", "FR"]) === 1, "DE-FR: Vectron MS technisch möglich, Zulassung FR fehlt");
expect(tier("traxx-ms3", ["DE", "FR"]) === 0, "DE-FR: TRAXX MS3 passt");

// Vollständige Erreichbarkeit im Festlandnetz (ohne Fähren/ruhende)
const reach = new Set(["DE"]), q = ["DE"];
while (q.length) { const c = q.shift(); for (const b of D.borders) { if (b.ferry || b.suspended || b.noThrough) continue; const n = b.a === c ? b.b : b.b === c ? b.a : null; if (n && !reach.has(n)) { reach.add(n); q.push(n); } } }
const unreachable = Object.entries(D.countries).filter(([iso, d]) => d.rail !== false && !reach.has(iso)).map(([iso]) => iso);
console.log("Von DE ohne Fähren/ruhende Übergänge nicht erreichbar:", unreachable.join(", ") || "keine");
expect(unreachable.every((c) => ["IE", "RU"].includes(c)), "nur IE und RU sind vom Festlandnetz getrennt");

const nVariants = Object.values(D.countries).reduce((n, d) => n + (d.variants || []).length, 0);
console.log(`${Object.keys(D.countries).length} Länder, ${D.borders.length} Grenzübergänge, ${nVariants} Netzvarianten, ${LOCOS.length} Loks, ${errors} Fehler`);
process.exit(errors ? 1 : 0);
