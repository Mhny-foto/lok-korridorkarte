// Erzeugt data/countries.js aus world-atlas (Natural Earth 50m, TopoJSON).
// Aufruf: node scripts/build-geo.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as topojson from "topojson-client";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// ISO 3166-1 numerisch -> ISO-2. Kosovo hat in world-atlas keine ID und wird über den Namen erkannt.
const ISO = {
  "008": "AL", "040": "AT", "070": "BA", "056": "BE", "100": "BG", "112": "BY", "756": "CH",
  "203": "CZ", "276": "DE", "208": "DK", "233": "EE", "724": "ES", "246": "FI", "250": "FR",
  "826": "GB", "300": "GR", "191": "HR", "348": "HU", "372": "IE", "380": "IT", "440": "LT",
  "442": "LU", "428": "LV", "498": "MD", "499": "ME", "807": "MK", "528": "NL", "578": "NO",
  "616": "PL", "620": "PT", "642": "RO", "688": "RS", "643": "RU", "752": "SE", "705": "SI",
  "703": "SK", "792": "TR", "804": "UA",
  // Länder ohne Bahnnetz, nur zur Darstellung (grau):
  "352": "IS", "470": "MT", "196": "CY",
};
const BY_NAME = { Kosovo: "XK" };

// Russland und Türkei auf den europanahen Teil beschneiden (Halbebene Länge <= LON_MAX).
const CLIP = { RU: 62, TR: 45, KZ: 62 };

const topo = JSON.parse(readFileSync(require.resolve("world-atlas/countries-50m.json"), "utf8"));
const fc = topojson.feature(topo, topo.objects.countries);

// Westgrenze für alle beschnittenen Länder: Teile jenseits der Datumsgrenze (Tschukotka bei -170°) entfernen.
const LON_MIN = -30;

function clipHalfPlane(ring, x, keepLeft) {
  // Sutherland–Hodgman gegen die Kante x (keepLeft: Punkte mit Länge <= x bleiben, sonst >= x)
  const inside = (p) => (keepLeft ? p[0] <= x : p[0] >= x);
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const cur = ring[i];
    const prev = ring[(i - 1 + ring.length) % ring.length];
    const curIn = inside(cur), prevIn = inside(prev);
    if (curIn) {
      if (!prevIn) out.push(intersect(prev, cur, x));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersect(prev, cur, x));
    }
  }
  return out;
}
function clipRing(ring, lonMax) {
  // Punkte jenseits der Datumsgrenze (Tschukotka, -180..-169) vorab entfernen; der Ring schließt dann
  // entlang des 180. Längengrads und wird anschließend bei lonMax beschnitten. Ein geometrischer Schnitt
  // bei LON_MIN würde Brückenkanten quer über die Karte erzeugen.
  const east = ring.filter((p) => p[0] >= LON_MIN);
  if (east.length < 3) return null;
  let out = clipHalfPlane(east, lonMax, true);
  if (out.length >= 3) {
    const f = out[0], l = out[out.length - 1];
    if (f[0] !== l[0] || f[1] !== l[1]) out.push([f[0], f[1]]);
  }
  return out.length >= 4 ? out : null;
}
function intersect(a, b, x) {
  const t = (x - a[0]) / (b[0] - a[0]);
  return [x, a[1] + t * (b[1] - a[1])];
}
function clipPolygon(poly, lonMax) {
  const rings = poly.map((r) => clipRing(r, lonMax)).filter(Boolean);
  return rings.length ? rings : null;
}
function clipGeometry(geom, lonMax) {
  if (geom.type === "Polygon") {
    const p = clipPolygon(geom.coordinates, lonMax);
    return p ? { type: "Polygon", coordinates: p } : null;
  }
  const polys = geom.coordinates.map((p) => clipPolygon(p, lonMax)).filter(Boolean);
  return polys.length ? { type: "MultiPolygon", coordinates: polys } : null;
}
function roundGeometry(geom) {
  const r = (c) => [Math.round(c[0] * 1000) / 1000, Math.round(c[1] * 1000) / 1000];
  const ring = (rg) => rg.map(r);
  if (geom.type === "Polygon") return { type: "Polygon", coordinates: geom.coordinates.map(ring) };
  return { type: "MultiPolygon", coordinates: geom.coordinates.map((p) => p.map(ring)) };
}

const features = [];
for (const f of fc.features) {
  const iso = ISO[f.id] || BY_NAME[f.properties.name];
  if (!iso) continue;
  let geom = f.geometry;
  if (CLIP[iso]) geom = clipGeometry(geom, CLIP[iso]);
  if (!geom) continue;
  features.push({ type: "Feature", id: iso, properties: { iso, name: f.properties.name }, geometry: roundGeometry(geom) });
}
features.sort((a, b) => a.id.localeCompare(b.id));

const missing = Object.values(ISO).concat(Object.values(BY_NAME)).filter((c) => !features.some((f) => f.id === c));
if (missing.length) console.warn("Fehlende Geometrien:", missing.join(", "));

mkdirSync(join(root, "data"), { recursive: true });
const out = "// Generiert von scripts/build-geo.mjs aus world-atlas (Natural Earth 50m). Nicht von Hand bearbeiten.\n" +
  "window.COUNTRY_GEO = " + JSON.stringify({ type: "FeatureCollection", features }) + ";\n";
writeFileSync(join(root, "data", "countries.js"), out);
console.log(`data/countries.js: ${features.length} Länder, ${(out.length / 1024).toFixed(0)} KB`);
