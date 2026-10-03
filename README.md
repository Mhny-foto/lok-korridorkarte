# Lok-Korridorkarte Europa

Interaktive Karte, die zeigt, was eine Lokomotive technisch können muss, um von einem europäischen Land in ein anderes zu fahren: **Spurweite**, **Stromsystem(e)** und **Zugbeeinflussung**. Die Analyse erfolgt auf Länderebene (Hauptnetz je Land plus Hinweise zu Abweichungen), nicht streckengenau.

## Benutzung

- `index.html` im Browser öffnen (funktioniert direkt per Doppelklick, ohne Server) oder `dist/lokkarte.html` als Einzeldatei weitergeben.
- **Startland** anklicken (grün), dann **Zielland** (rot). Die App schlägt Korridore über Transitländer (blau) vor, sortiert nach Zahl der Grenzübergänge, Spurwechseln und Entfernung.
- Weitere Klicks fügen Transitländer hinzu oder entfernen sie. Klick auf Start oder Ziel hebt die Auswahl auf.
- **Nur manuell wählen**: jeder Klick schaltet ein Land um, keine Routenvorschläge.
- **Zugfähren, ruhende und nicht durchgehende Grenzübergänge zulassen**: z. B. Rostock–Trelleborg, Vainikkala (FI–RU) oder Dublin–Belfast.
- **Einfärbung** (oben rechts): Karte nach Spurweite, Hauptstromsystem oder Zugbeeinflussungs-Familie einfärben.

Das Ergebnis listet alle Spurweiten, Stromsysteme und Zugsicherungssysteme des Korridors, warnt vor Spurwechseln, nicht elektrifizierten Netzen und Sonderübergängen und zeigt je Land Hinweise und Quellen.

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html`, `app.js` | App (Leaflet-Karte, Routing über den Grenzgraphen, Auswertung) |
| `data/rail.js` | Handgepflegte Fachdaten: Systeme, Länder, Grenzübergänge |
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

Grenzübergänge in `borders`: `gaugeChange` (Spurwechsel), `ferry` (Zugfähre), `suspended` (derzeit kein Verkehr), `noThrough` (kein Anschluss ans Hauptnetz des Nachbarn), `note`.

## Quellen und Grenzen

Daten aus Vorwissen zusammengestellt und per Websuche gegengeprüft (Wikipedia, ERA/ERTMS-Deployment, Railway Gazette, IRJ, Infrastrukturbetreiber), Stand Oktober 2026; die Quellen stehen je Land im Datensatz. Nicht erfasst: GSM-R/FRMCS, Lichtraumprofil, Achslast, Zulassungen. Ausnahmen wie die Betuweroute (25 kV + ETCS in den Niederlanden) oder Hochgeschwindigkeitsnetze stehen als Hinweis, nicht als eigene Route. Für reale Fahrten gelten die Netzzugangsbedingungen der Infrastrukturbetreiber.

Ländergrenzen: Natural Earth (public domain) über das npm-Paket `world-atlas`. Kartenkacheln: OpenStreetMap-Mitwirkende (ODbL).
