// Browser-Test: öffnet index.html per file://, klickt Schweiz und Niederlande an und prüft das Ergebnis.
// Aufruf: node scripts/screenshot.mjs [ausgabeordner]
import { chromium } from "playwright";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv[2] || join(root, "dist");
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium" });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
// Kacheln sind im Container nicht erreichbar; Anfragen abbrechen statt lange warten.
await page.route("**/tile.openstreetmap.org/**", (r) => r.abort());

await page.goto(pathToFileURL(join(root, "index.html")).href);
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

const state = await page.evaluate(() => ({ start: window.__railmap.state.start, end: window.__railmap.state.end, routes: window.__railmap.state.routes.map((r) => r.join("-")), selected: window.__railmap.selectedList() }));
const result = await page.locator("#result").innerText();
await page.screenshot({ path: join(outDir, "screenshot-ch-nl.png") });

// Einfärbung nach Zugbeeinflussung
await page.selectOption("#colorMode", "atp");
await page.waitForTimeout(100);
await page.screenshot({ path: join(outDir, "screenshot-atp.png") });

await browser.close();

let failed = 0;
const check = (c, m) => { console.log((c ? "ok: " : "FEHLER: ") + m); if (!c) failed++; };
check(pathCount >= 40, `${pathCount} Länderpolygone gerendert`);
check(errors.length === 0, "keine Browser-Fehler" + (errors.length ? "\n  " + errors.join("\n  ") : ""));
check(state.start === "CH" && state.end === "NL", `Start ${state.start}, Ziel ${state.end}`);
check(state.routes[0] === "CH-DE-NL", `erste Route ${state.routes[0]}`);
check(state.selected.join("-") === "CH-DE-NL", `Auswahl ${state.selected.join("-")}`);
for (const s of ["15 kV 16,7 Hz AC", "1,5 kV DC", "PZB 90", "ATB-EG", "ETCS (Baseline 3)", "Durchgehend Normalspur"]) check(result.includes(s), `Ergebnis enthält „${s}“`);
console.log(`Screenshots in ${outDir}`);
process.exit(failed ? 1 : 0);
