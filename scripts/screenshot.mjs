// Browser-Test: öffnet index.html per file://, klickt Schweiz und Niederlande an, prüft Ergebnis, Varianten,
// Lok-Abgleich und Deep Links. Aufruf: node scripts/screenshot.mjs [ausgabeordner]
import { chromium } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { existsSync, mkdirSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv[2] || join(root, "dist");
mkdirSync(outDir, { recursive: true });

// Chromium: Umgebungsvariable, vorinstallierter Browser der Cloud-Umgebung, sonst Playwright-eigener Download.
const preinstalled = "/opt/pw-browsers/chromium";
const executablePath = process.env.CHROMIUM_PATH || (existsSync(preinstalled) ? preinstalled : undefined);
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
await page.route("**/tile.openstreetmap.org/**", (r) => r.abort());

const indexUrl = pathToFileURL(join(root, "index.html")).href;
await page.goto(indexUrl);
await page.waitForSelector("#map path.leaflet-interactive");
const pathCount = await page.$$eval("#map path.leaflet-interactive", (els) => els.length);

async function clickLatLng(lat, lng) {
  const pt = await page.evaluate(([la, lo]) => { const p = window.__railmap.map.latLngToContainerPoint([la, lo]); return [p.x, p.y]; }, [lat, lng]);
  const box = await page.locator("#map").boundingBox();
  await page.mouse.click(box.x + pt[0], box.y + pt[1]);
}
await clickLatLng(46.8, 8.2);  // Schweiz
await clickLatLng(52.3, 5.5);  // Niederlande
await page.waitForTimeout(200);

const state = await page.evaluate(() => ({ start: window.__railmap.state.start, end: window.__railmap.state.end, routes: window.__railmap.state.routes.map((r) => r.join("-")), selected: window.__railmap.selectedList(), hash: location.hash }));
const result = await page.locator("#result").innerText();
const locosText = await page.locator("#locos").innerText();
const firstLoco = await page.locator("#locos .loco").first().innerText();
await page.screenshot({ path: join(outDir, "screenshot-ch-nl.png") });

// Variante Betuweroute per Checkbox aktivieren und Hauptnetz abwählen
await page.check('input[data-iso="NL"][data-vid="betuwe"]');
await page.uncheck('input[data-iso="NL"][data-vid="main"]');
await page.waitForTimeout(100);
const resultBetuwe = await page.locator("#result").innerText();
const hashBetuwe = await page.evaluate(() => location.hash);

// Einfärbung nach Zugbeeinflussung
await page.selectOption("#colorMode", "atp");
await page.waitForTimeout(100);
await page.screenshot({ path: join(outDir, "screenshot-atp.png") });

// Lok-Einfärbung
await page.selectOption("#colorMode", "loco");
await page.selectOption("#locoSelect", "vectron-ms");
await page.waitForTimeout(100);
const hashLoco = await page.evaluate(() => location.hash);
await page.screenshot({ path: join(outDir, "screenshot-loco.png") });

// Deep Link in frischer Seite
await page.goto(indexUrl + "#ES-FR-DE-PL~v.ES.-main.hs~c.power");
await page.waitForSelector("#map path.leaflet-interactive");
await page.waitForTimeout(200);
const deep = await page.evaluate(() => ({ selected: window.__railmap.selectedList(), colorMode: window.__railmap.state.colorMode, variants: Object.keys(window.__railmap.state.variants), result: document.getElementById("result").innerText }));

await browser.close();

let failed = 0;
const check = (c, m) => { console.log((c ? "ok: " : "FEHLER: ") + m); if (!c) failed++; };
check(pathCount >= 40, `${pathCount} Länderpolygone gerendert`);
check(errors.length === 0, "keine Browser-Fehler" + (errors.length ? "\n  " + errors.join("\n  ") : ""));
check(state.start === "CH" && state.end === "NL", `Start ${state.start}, Ziel ${state.end}`);
check(state.routes[0] === "CH-DE-NL", `erste Route ${state.routes[0]}`);
check(state.selected.join("-") === "CH-DE-NL", `Auswahl ${state.selected.join("-")}`);
check(state.hash === "#CH-DE-NL", `Link-Hash ${state.hash}`);
for (const s of ["15 kV 16,7 Hz AC", "1,5 kV DC", "PZB 90", "ATB-EG", "ETCS (Baseline 3)", "Durchgehend Normalspur"]) check(result.includes(s), `Ergebnis enthält „${s}“`);
check(firstLoco.includes("Vectron MS") && firstLoco.includes("passt"), `erste Lok: ${firstLoco.split("\n")[0]}`);
check(locosText.includes("Dragon 2") && locosText.includes("nicht passend"), "Dragon 2 als nicht passend gelistet");
check(resultBetuwe.includes("25 kV 50 Hz AC") && !resultBetuwe.includes("1,5 kV DC"), "Betuweroute-Variante: 25 kV statt 1,5 kV");
check(hashBetuwe === "#CH-DE-NL~v.NL.-main.betuwe", `Hash mit Variante ${hashBetuwe}`);
check(hashLoco === "#CH-DE-NL~v.NL.-main.betuwe~l.vectron-ms", `Hash mit Lok ${hashLoco}`);
check(deep.selected.join("-") === "ES-FR-DE-PL", `Deep Link Auswahl ${deep.selected.join("-")}`);
check(deep.colorMode === "power" && deep.variants.join() === "ES", `Deep Link Einfärbung ${deep.colorMode}, Varianten ${deep.variants.join()}`);
check(deep.result.includes("Durchgehend Normalspur") && !deep.result.includes("1668"), "Deep Link: spanisches HS-Netz ohne Spurwechsel");
console.log(`Screenshots in ${outDir}`);
process.exit(failed ? 1 : 0);
