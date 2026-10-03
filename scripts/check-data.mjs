// Prüft Datensatz und Routing ohne Browser. Aufruf: node scripts/check-data.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const win = { document: null };
vm.runInNewContext(readFileSync(join(root, "data/rail.js"), "utf8"), { window: win });
vm.runInNewContext(readFileSync(join(root, "data/countries.js"), "utf8"), { window: win });
const D = win.RAIL_DATA, GEO = win.COUNTRY_GEO;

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

// Vollständige Erreichbarkeit im Festlandnetz (ohne Fähren/ruhende)
const reach = new Set(["DE"]), q = ["DE"];
while (q.length) { const c = q.shift(); for (const b of D.borders) { if (b.ferry || b.suspended || b.noThrough) continue; const n = b.a === c ? b.b : b.b === c ? b.a : null; if (n && !reach.has(n)) { reach.add(n); q.push(n); } } }
const unreachable = Object.entries(D.countries).filter(([iso, d]) => d.rail !== false && !reach.has(iso)).map(([iso]) => iso);
console.log("Von DE ohne Fähren/ruhende Übergänge nicht erreichbar:", unreachable.join(", ") || "keine");
expect(unreachable.every((c) => ["IE", "RU"].includes(c)), "nur IE und RU sind vom Festlandnetz getrennt");

console.log(`${Object.keys(D.countries).length} Länder, ${D.borders.length} Grenzübergänge, ${errors} Fehler`);
process.exit(errors ? 1 : 0);
