import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import readXlsx from "read-excel-file/universal";
import { leererEntwurf, leereStammdaten } from "../src/formular/entwurf.ts";
import { liesRechnungen, type Blatt, type Zellwert } from "../src/import/einlesen.ts";
import { packeZip } from "../src/import/zip.ts";
import { SPALTEN_POSITIONEN, SPALTEN_RECHNUNGEN } from "../src/import/spalten.ts";

type Werte<S> = Partial<Record<keyof S, Zellwert>>;
const tag = (s: string) => new Date(`${s}T00:00:00Z`);
const zeile = (spalten: object, werte: Record<string, Zellwert>) => Object.keys(spalten).map((k) => werte[k] ?? null);
const kopf = (spalten: Record<string, { titel: string; pflicht?: boolean }>) => Object.values(spalten).map((s) => s.titel + (s.pflicht ? " *" : ""));

const R = { nummer: "1", datum: tag("2026-03-16"), leistungVon: tag("2026-03-10"), kundeName: "Muster GmbH", strasse: "Weg 1", plz: "01234", ort: "Stadt" };
const P = { nummer: "1", bezeichnung: "Workshop", menge: 2, einheit: "Tag", preis: 950 };

function mappe(r: Werte<typeof SPALTEN_RECHNUNGEN>[], p: Werte<typeof SPALTEN_POSITIONEN>[]): Blatt[] {
  return [
    { sheet: "Anleitung", data: [["Text"]] },
    { sheet: "Rechnungen", data: [kopf(SPALTEN_RECHNUNGEN), ...r.map((w) => zeile(SPALTEN_RECHNUNGEN, w))] },
    { sheet: "Positionen", data: [kopf(SPALTEN_POSITIONEN), ...p.map((w) => zeile(SPALTEN_POSITIONEN, w))] },
  ];
}
const lies = (r: Werte<typeof SPALTEN_RECHNUNGEN>[], p: Werte<typeof SPALTEN_POSITIONEN>[]) => liesRechnungen(mappe(r, p), leereStammdaten());

describe("Excel-Import", () => {
  it("setzt Rechnungen aus beiden Blättern zusammen", () => {
    const e = lies([R, { ...R, nummer: "2" }], [P, { ...P, nummer: "2", preis: 85.5, einheit: "stunden", menge: 0.1 + 0.2 }, { ...P, bezeichnung: "Fahrt" }]);
    expect(e.allgemein).toEqual([]);
    expect(e.hinweise).toEqual([]);
    expect(e.rechnungen.map((x) => x.fehler)).toEqual([[], []]);
    expect(e.rechnungen[0]!.rechnung.positionen.map((p) => p.bezeichnung)).toEqual(["Workshop", "Fahrt"]);
    expect(e.rechnungen[0]!.rechnung).toMatchObject({ datum: "2026-03-16", faelligAm: "2026-03-30" });
    expect(e.rechnungen[1]!.rechnung.positionen[0]).toMatchObject({ menge: 0.3, einheit: "Stunde", einzelpreisCent: 8550 });
  });

  it("überspringt Beispiel- und Leerzeilen, auch mit Formelergebnissen", () => {
    const e = lies([{ ...R, nummer: "BEISPIEL" }, { summe: 0 }, R], [{ ...P, nummer: "BEISPIEL" }, { betrag: 0 }, P]);
    expect(e.allgemein).toEqual([]);
    expect(e.rechnungen.map((x) => x.zeile)).toEqual([4]);
  });

  it("versteht Zahlen und Daten in verschiedener Form", () => {
    const e = lies([{ ...R, nummer: 2026001, datum: "16.3.2026", plz: 1234, land: "Österreich" }, { ...R, plz: 1234 }], [{ ...P, nummer: "2026001", preis: "1.250,50" }, P]);
    expect(e.rechnungen[0]!.rechnung).toMatchObject({ nummer: "2026001", datum: "2026-03-16", kunde: { land: "AT", plz: "1234" } });
    expect(e.rechnungen[0]!.rechnung.positionen[0]!.einzelpreisCent).toBe(125050);
    expect(e.rechnungen[1]!.rechnung.kunde.plz).toBe("01234");
  });

  it("übernimmt Kundendaten aus früheren Zeilen", () => {
    const knapp = { nummer: "2", datum: R.datum, leistungVon: R.leistungVon, kundeName: R.kundeName, ansprechpartner: "Neu" };
    const e = lies([{ ...R, ansprechpartner: "Alt", land: "AT" }, knapp, { ...knapp, nummer: "3", kundeName: "Fremd" }], [P, { ...P, nummer: "2" }, { ...P, nummer: "3" }]);
    expect(e.rechnungen[1]!.rechnung.kunde).toMatchObject({ strasse: "Weg 1", ort: "Stadt", land: "AT", ansprechpartner: "Neu" });
    expect(e.rechnungen[2]!.fehler.map((f) => f.meldung)).toContain("Kunde: Straße fehlt.");
  });

  it("nutzt die Kundenliste für fehlende Anschriften", () => {
    const kunde = { ...leererEntwurf().kunde, id: "1", name: "Stammkunde", strasse: "Allee 5", plz: "04109", ort: "Leipzig", land: "DE" };
    const e = liesRechnungen(mappe([{ nummer: "1", datum: R.datum, leistungVon: R.leistungVon, kundeName: "Stammkunde" }], [P]), leereStammdaten(), [kunde]);
    expect(e.rechnungen[0]!.fehler).toEqual([]);
    expect(e.rechnungen[0]!.rechnung.kunde).toEqual({ name: "Stammkunde", strasse: "Allee 5", plz: "04109", ort: "Leipzig", land: "DE" });
  });

  it("nennt Fehler mit Blatt und Zeile", () => {
    const e = lies(
      [R, R, { ...R, nummer: "3" }, { ...R, nummer: tag("2026-01-01") }],
      [P, { ...P, menge: "viel", einheit: "Elle" }, { ...P, preis: 33.333333 }, { ...P, nummer: "9" }, { ...P, nummer: null }],
    );
    const [a, , c, d] = e.rechnungen;
    expect(a!.fehler).toEqual([
      { ort: "Rechnungen, Zeile 2", meldung: "Rechnungsnummer „1“ kommt mehrfach vor (auch in Zeile 3)." },
      { ort: "Positionen, Zeile 3", meldung: "Menge muss größer als 0 sein." },
      { ort: "Positionen, Zeile 3", meldung: "Einheit „Elle“ ist unbekannt." },
      { ort: "Positionen, Zeile 4", meldung: "Einzelpreis fehlt oder ist ungültig (höchstens zwei Nachkommastellen)." },
    ]);
    expect(c!.fehler[0]!.meldung).toContain("keine Zeile zu dieser Rechnung");
    expect(d!.fehler[0]!.meldung).toContain("in ein Datum umgewandelt");
    expect(e.allgemein).toEqual([
      { ort: "Positionen, Zeile 5", meldung: "Zur Rechnungsnummer „9“ gibt es keine Rechnung." },
      { ort: "Positionen, Zeile 6", meldung: "Rechnungsnummer fehlt." },
    ]);
  });

  it("erklärt fehlende Blätter und Spalten und meldet fremde Spalten", () => {
    expect(liesRechnungen([{ sheet: "Tabelle1", data: [] }], leereStammdaten()).allgemein).toHaveLength(2);
    const m = mappe([R], [P]);
    m[1]!.data[0]![5] = "Kundin";
    const e = liesRechnungen(m, leereStammdaten());
    expect(e.allgemein[0]!.meldung).toBe("Diese Spalten fehlen: „Kunde“.");
    m[1]!.data[0]![5] = "Kunde";
    m[1]!.data[0]!.push("Notiz");
    expect(liesRechnungen(m, leereStammdaten()).hinweise[0]).toContain("„Notiz“");
  });
});

describe("ZIP", () => {
  it("überschreibt gleichnamige Dateien nicht", () => {
    const d = (name: string, n: number) => ({ name, inhalt: new Uint8Array([n]) });
    const zip = unzipSync(packeZip([d("R_1.pdf", 1), d("r_1.PDF", 2), d("R_1.pdf", 3)]));
    expect(Object.entries(zip).map(([n, i]) => [n, i[0]])).toEqual([["R_1.pdf", 1], ["r_1_2.PDF", 2], ["R_1_3.pdf", 3]]);
  });
});

describe("Vorlage", () => {
  it("passt zum Import und enthält außer dem Beispiel keine Rechnungen", async () => {
    const datei = new Blob([readFileSync(new URL("../public/Rechnungsvorlage.xlsx", import.meta.url))]);
    const blaetter = (await readXlsx(datei)) as Blatt[];
    expect(liesRechnungen(blaetter, leereStammdaten())).toEqual({
      rechnungen: [], hinweise: [], allgemein: [{ ort: "Rechnungen", meldung: "Die Datei enthält keine Rechnungen." }],
    });
    // Das Beispiel selbst muss fehlerfrei sein.
    for (const b of blaetter) for (const z of b.data) if (z[0] === "BEISPIEL") z[0] = "1";
    const { rechnungen } = liesRechnungen(blaetter, leereStammdaten());
    expect(rechnungen.map((r) => r.fehler)).toEqual([[]]);
  });
});
