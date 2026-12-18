// Baut zwei Einzeldateien:
//  dist/lokkarte.html          alles inline (Leaflet, Daten, App) – läuft offline per Doppelklick
//  dist/lokkarte-artifact.html Variante für claude.ai-Artifacts: ohne äußeres Dokumentgerüst, Leaflet-JS vom CDN
// Aufruf: node scripts/build-standalone.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const inlineJs = (js) => js.replace(/<\/script/gi, "<\\/script");
const inlineCss = (css) => css.replace(/<\/style/gi, "<\\/style");

const base = read("index.html");
const leafletCss = inlineCss(read("vendor/leaflet/leaflet.css"));
const leafletJs = inlineJs(read("vendor/leaflet/leaflet.js"));
const data = `<script>${inlineJs(read("data/countries.js"))}</script>\n<script>${inlineJs(read("data/rail.js"))}</script>\n<script>${inlineJs(read("data/locos.js"))}</script>\n<script>${inlineJs(read("app.js"))}</script>`;

function assemble(leafletScriptTag) {
  let html = base;
  const rep = (from, to) => { if (!html.includes(from)) throw new Error("Marker fehlt: " + from); html = html.replace(from, to); };
  // Die CSP der Website verbietet Inline-Skripte; die Einzeldateien bestehen genau daraus.
  const csp = html.match(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/);
  if (!csp) throw new Error("CSP-Meta-Tag fehlt in index.html");
  rep(csp[0], "");
  rep('<link rel="stylesheet" href="vendor/leaflet/leaflet.css">', `<style>${leafletCss}</style>`);
  rep('<script src="vendor/leaflet/leaflet.js"></script>', leafletScriptTag);
  rep('<script src="data/countries.js"></script>\n<script src="data/rail.js"></script>\n<script src="data/locos.js"></script>\n<script src="app.js"></script>', data);
  if (/src="(vendor|data|app)/.test(html)) throw new Error("Nicht alle lokalen Referenzen ersetzt");
  return html;
}

mkdirSync(join(root, "dist"), { recursive: true });

const standalone = assemble(`<script>${leafletJs}</script>`);
writeFileSync(join(root, "dist/lokkarte.html"), standalone);
console.log(`dist/lokkarte.html: ${(standalone.length / 1024).toFixed(0)} KB`);

// Artifact: Inhalt von <head> (ohne charset/viewport) plus <body>-Inhalt, Leaflet-JS von cdnjs.
const cdn = assemble('<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>');
const head = cdn.match(/<head>([\s\S]*?)<\/head>/)[1].replace(/<meta[^>]*>\s*/g, "");
const body = cdn.match(/<body>([\s\S]*?)<\/body>/)[1];
const artifact = head.trim() + "\n" + body.trim() + "\n";
writeFileSync(join(root, "dist/lokkarte-artifact.html"), artifact);
console.log(`dist/lokkarte-artifact.html: ${(artifact.length / 1024).toFixed(0)} KB`);
