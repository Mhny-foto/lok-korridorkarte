# Lok-Korridorkarte Europa

Live-Version: <https://mhny-foto.github.io/lok-korridorkarte/>

Interaktive Karte, die zeigt, was eine Lokomotive technisch können muss, um von einem europäischen Land in ein anderes zu fahren: **Spurweite**, **Stromsystem(e)** und **Zugbeeinflussung**. Die Analyse erfolgt auf Länderebene (Hauptnetz je Land plus Hinweise zu Abweichungen), nicht streckengenau.

## Benutzung

- `index.html` im Browser öffnen (funktioniert direkt per Doppelklick, ohne Server) oder `dist/lokkarte.html` als Einzeldatei weitergeben.
- **Startland** anklicken (grün), dann **Zielland** (rot). Die App schlägt Korridore über Transitländer (blau) vor, sortiert nach Zahl der Grenzübergänge, Spurwechseln und Entfernung.
- Weitere Klicks fügen Transitländer hinzu oder entfernen sie. Klick auf Start oder Ziel hebt die Auswahl auf.
- **Nur manuell wählen**: jeder Klick schaltet ein Land um, keine Routenvorschläge.
- **Zugfähren, ruhende und nicht durchgehende Grenzübergänge zulassen**: z. B. Rostock–Trelleborg, Vainikkala (FI–RU) oder Dublin–Belfast.
- **Einfärbung** (oben rechts): Karte nach Spurweite, Hauptstromsystem, Zugbeeinflussungs-Familie oder **Lokomotive** einfärben. Bei einer Lok zeigt die Karte, wo sie zugelassen ist (grün), wo sie technisch passen würde (gelb) und wo Spurweite, Strom oder Zugsicherung nicht passen (grau).
- **Netzvarianten**: In der Länderliste lassen sich Sonderstrecken je Land zuschalten, z. B. Betuweroute oder HSL-Zuid (NL), Hochgeschwindigkeitsnetz (ES, IT, FR, BE), Kanaltunnel/HS1 (GB), ETCS-Strecken (DE, AT, HU, SE, PL). Das Hauptnetz lässt sich abwählen, wenn eine Variante aktiv ist („nur Betuweroute bis Rotterdam“).
- **Link kopieren**: Der Zustand steht im URL-Hash, z. B. `#CH-DE-NL~v.NL.-main.betuwe~l.vectron-ms` (Route, Varianten je Land, Lok-Einfärbung; `m.` für manuelle Auswahl, `s` für Sonderübergänge, `c.power` für andere Einfärbungen).

Das Ergebnis listet alle Spurweiten, Stromsysteme und Zugsicherungssysteme des Korridors, warnt vor Spurwechseln, nicht elektrifizierten Netzen und Sonderübergängen, bewertet die Loks der Datenbank in drei Stufen (passt, Zulassung fehlt, technisch nicht passend) und zeigt je Land Hinweise und Quellen.

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html`, `app.js` | App (Leaflet-Karte, Routing über den Grenzgraphen, Auswertung) |
| `data/rail.js` | Handgepflegte Fachdaten: Systeme, Länder mit Netzvarianten, Grenzübergänge |
| `data/locos.js` | Lok-Datenbank: Stromsysteme, Zugsicherungs-Familien, typische Zulassungen |
| `.github/workflows/ci.yml` | Prüft Datensatz, Build-Konsistenz und Browser-Test bei jedem Push |
| `.github/workflows/pages.yml` | Veröffentlicht die Seite auf GitHub Pages (Push auf `main`) |
| `data/countries.js` | Ländergrenzen (GeoJSON), generiert aus Natural Earth 50m via `world-atlas` |
| `vendor/leaflet/` | Leaflet 1.9.4 (lokale Kopie, läuft offline) |
| `dist/lokkarte.html` | Alles in einer Datei inklusive Leaflet, läuft offline |
| `dist/lokkarte-artifact.html` | Variante für claude.ai-Artifacts (ohne Dokumentgerüst, Leaflet vom CDN) |
| `scripts/build-geo.mjs` | erzeugt `data/countries.js` |
| `scripts/build-standalone.mjs` | erzeugt `dist/lokkarte.html` |
| `scripts/check-data.mjs` | Datenvalidierung und Routing-Tests |
| `scripts/screenshot.mjs` | Browser-Test mit Playwright (Klick CH → NL, Screenshots) |

```sh
npm install
npm run build      # Geodaten + Standalone-Datei
npm run check      # Datensatz und Routing prüfen
npm run test:browser
```

## Datenmodell

Je Land in `data/rail.js`:

- `gauge`: Spurweiten der Netze, erste = Hauptnetz (`1435`, `1668`, `1520`, `1524`, `1600`)
- `power`: Stromsysteme des Hauptnetzes (`15kV`, `25kV`, `3kV`, `1.5kV`, `750V`, `diesel`)
- `atp.required`: Zugbeeinflussung, die eine Lok für das Hauptnetz braucht; `atp.legacy`: vorhanden, aber nicht zwingend
- `etcs`: Stand des ETCS-Ausbaus (`flächendeckend`, `Korridore`, `einzelne Strecken`, `geplant`)
- `notes`, `sources`

- `variants` (optional): Sonderstrecken mit eigener `gauge`, `power`, `atp`, `label`, `note`; die ID erscheint im Link

Grenzübergänge in `borders`: `gaugeChange` (Spurwechsel), `ferry` (Zugfähre), `suspended` (derzeit kein Verkehr), `noThrough` (kein Anschluss ans Hauptnetz des Nachbarn), `note`.

Loks in `data/locos.js`: `gauge` (eine Spurweite), `power` (Stromsysteme), `diesel`, `atp` (Zugsicherungs-Familien wie `Indusi`, `ATB`, `ETCS`), `approvals` (Länder mit Zulassung der Baureihe), `note`, `sources`. Der Abgleich prüft Spurweite, Strom, Diesel, Zugsicherungs-Familien und Zulassungen gegen die effektiven Anforderungen des Korridors.

## GitHub Pages

Der Workflow `pages.yml` veröffentlicht bei jedem Push auf `main` die Seite (mit OpenStreetMap-Hintergrund). Einmalig in den Repository-Einstellungen unter *Pages* als Quelle **GitHub Actions** wählen. Die Seite erscheint dann unter `https://mhny-foto.github.io/lok-korridorkarte/`. Die OSM-Kacheln stammen vom öffentlichen Tile-Server; für eine kleine, private Nutzung ist das im Rahmen der [OSM Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/), bei größerer Reichweite einen eigenen Tile-Anbieter eintragen (`app.js`, `L.tileLayer`).

## Quellen und Grenzen

Daten aus Vorwissen zusammengestellt und per Websuche gegengeprüft (Wikipedia, ERA/ERTMS-Deployment, Railway Gazette, IRJ, Infrastrukturbetreiber), Stand Oktober 2026; die Quellen stehen je Land im Datensatz. Nicht erfasst: GSM-R/FRMCS, Lichtraumprofil, Achslast, Zulassungen. Ausnahmen wie die Betuweroute (25 kV + ETCS in den Niederlanden) oder Hochgeschwindigkeitsnetze stehen als Hinweis, nicht als eigene Route. Für reale Fahrten gelten die Netzzugangsbedingungen der Infrastrukturbetreiber.

## Lizenz und Drittkomponenten

Code und Fachdaten dieses Repositories stehen unter der [MIT-Lizenz](LICENSE), Copyright (c) 2026 Mhny-foto.

- **Leaflet 1.9.4** (`vendor/leaflet/`): BSD-2-Clause, Copyright Volodymyr Agafonkin, siehe `vendor/leaflet/LICENSE`.
- **Ländergrenzen** (`data/countries.js`): Natural Earth, gemeinfrei (public domain); erzeugt mit den Build-Werkzeugen `world-atlas` und `topojson-client` (ISC-Lizenz, nicht mitverteilt).
- **Kartenkacheln**: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende, Daten unter ODbL; Nutzung des öffentlichen Tile-Servers gemäß [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/).
- **Fachtexte** in `data/rail.js` und `data/locos.js` sind eigene Formulierungen; die verlinkten Quellen dienen als Belege, es wurde kein Text übernommen. Baureihen- und Produktnamen (z. B. Vectron, TRAXX) sind Marken der jeweiligen Hersteller und werden nur beschreibend genannt.
