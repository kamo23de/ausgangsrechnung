# Ausgangsrechnung

Erzeugt elektronische Rechnungen im Format ZUGFeRD (Profil EN 16931) für Kleinunternehmer nach § 19 UStG.
Die Anwendung läuft vollständig im Browser; Rechnungsdaten verlassen den Rechner nicht.

**Anwendung:** https://kamo23de.github.io/ausgangsrechnung/

## Stand

- [x] **Etappe 1:** Rechnungskern (Modell, Prüfung, XML, PDF/A-3)
- [x] **Etappe 2:** Webformular mit Vorschau und Download
- [x] **Etappe 3:** Excel-Import mit ZIP-Ausgabe
- [x] **Etappe 4:** GiroCode, Kundenliste, fortlaufende Nummern, Datensicherung
- [x] **Etappe 5:** Kundenblatt und Jahresauswahl im Excel-Import, XRechnung für Behörden
- [x] **Etappe 6:** Storno, Korrektur und Lieferantennummer

## Auf dem iPad

Die Seite ist für iPad und iPad mini im Hoch- und Querformat ausgelegt. Im Hochformat liegen Summe und Knöpfe in einer Leiste am unteren Rand.

Für den Home-Bildschirm öffnest du die Seite in Safari und wählst Teilen → „Zum Home-Bildschirm“. Die App vom Home-Bildschirm hat einen eigenen Speicher, getrennt von Safari. Deine Daten überträgst du mit der Datensicherung unter „Daten“.

## Befehle

Benötigt Node.js ab Version 24.

| Befehl | Zweck |
|---|---|
| `npm install` | Abhängigkeiten installieren |
| `npm run dev` | Webseite lokal starten |
| `npm test` | alle Tests, inklusive Konformitätsprüfung |
| `npm run beispiel` | `beispiele/workshop.json` nach `ausgabe/` erzeugen und prüfen |
| `npm run vorlage` | `public/Rechnungsvorlage.xlsx` neu erzeugen, nötig nach Änderungen an `src/import/spalten.ts` |
| `npm run build` | fertige Webseite nach `dist/` bauen |

## Veröffentlichung

Jeder Push auf `main` wird getestet, gebaut und auf GitHub Pages veröffentlicht (`.github/workflows/veroeffentlichen.yml`).
Schlägt ein Test fehl, bleibt die bisherige Fassung online.

## Aufbau

`src/kern/` enthält die gesamte Fachlogik ohne Bezug zur Oberfläche. Formular und Excel-Import nutzen beide `erzeugeRechnung()`.
`src/formular/` enthält die Oberfläche (Preact). `entwurf.ts` übersetzt die eingetippten Werte in eine Rechnung.

`src/import/` liest die Excel-Datei. Die Spalten stehen in `spalten.ts`, daraus entsteht auch die Vorlage.

Eigene Daten, Kundenliste, Liste der erzeugten Rechnungen und der aktuelle Entwurf liegen im `localStorage` des Browsers. Sie sind an Browser und Adresse gebunden und
gehen verloren, wenn die Websitedaten gelöscht werden.

Jede Testrechnung wird mit fremden Werkzeugen geprüft: XML-Schema und Geschäftsregeln von Factur-X 1.09 / ZUGFeRD 2.5
(`@stafyniaksacha/facturx`), KoSIT-Regeln für XRechnung 3.0.2 (`xrechnung-validator`) sowie PDF/A-3b (veraPDF als `@typfolio/verapdf-wasm`). Alle sind reine Entwicklungswerkzeuge
und nicht Teil der ausgelieferten Webseite.

## Entscheidungen

- **GiroCode:** Jede Rechnung mit Zahlbetrag trägt einen QR-Code nach EPC069-12 mit Empfänger, IBAN, Betrag und Rechnungsnummer.
- **XRechnung:** Hat ein Kunde eine Leitweg-ID (BT-10), entsteht statt der ZUGFeRD-PDF eine XRechnung 3.0 als CII-XML. Die PDF-Vorschau dient dann nur der Kontrolle.
- **Storno:** Eine Stornorechnung (Belegart 384) hebt die ursprüngliche Rechnung vollständig auf, mit negativen Mengen, eigener Nummer und Bezug (BG-3). Danach folgt eine neue, korrigierte Rechnung. Teilstornos gibt es nicht.
- **Lieferantennummer:** Sie gehört zum Kunden und steht in BT-29.
- **Eigene Daten aus Excel:** Das freiwillige Blatt „Ich“ überschreibt beim Import die ausgefüllten Angaben unter „Meine Daten“. Leere Angaben und ein leeres Blatt ändern nichts. Erkannt werden Bezeichnung und Wert nebeneinander oder Überschriften mit Werten darunter.
- **Excel-Kunden:** Das Blatt „Kunden“ ist über die Kundennummer verbunden. Fehlt eine Nummer dort, gilt die im Browser gespeicherte Kundenliste.
- **Excel-Import:** Fehlerhafte Rechnungen werden mit Blatt und Zeile gemeldet und ausgelassen, gültige trotzdem erzeugt.
  Fehlt die Anschrift, gilt die eines gleichnamigen Kunden aus einer früheren Zeile.
- **Zahleneingabe** ist deutsch: „1.250“ sind eintausendzweihundertfünfzig, „85.5“ gilt als 85,50.
- **Beträge** werden in ganzen Cent gerechnet, jede Position wird kaufmännisch gerundet.
- **Steuer:** Kategorie „E“ mit 0 % und Hinweis auf § 19 UStG.
- **Verkäuferkennung (BT-29):** Ohne USt-IdNr. steht hier die Steuernummer, weil Regel BR-CO-26 eine Kennung verlangt.
- **Workshop-Titel, Ort und Angebotsnummer** stehen im XML als Bemerkung (BT-22); die Norm hat dafür keine passenden Felder.

Echte Rechnungsdaten gehören nicht ins Repository; `*.xlsx` (außer der Vorlage), `*.pdf` und `daten/` sind ausgeschlossen.
