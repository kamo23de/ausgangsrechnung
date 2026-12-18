import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import readXlsx from "read-excel-file/universal";
import { leererEntwurf, leereStammdaten } from "../src/formular/entwurf.ts";
import { liesEigeneDaten, liesRechnungen, type Blatt, type Zellwert } from "../src/import/einlesen.ts";
import { gesamtbetrag } from "../src/kern/berechnung.ts";
import { verzeichne } from "../src/formular/verzeichnis.ts";
import { packeZip } from "../src/import/zip.ts";
import { SPALTEN_KUNDEN, SPALTEN_POSITIONEN, SPALTEN_RECHNUNGEN } from "../src/import/spalten.ts";

type Werte<S> = Partial<Record<keyof S, Zellwert>>;
const tag = (s: string) => new Date(`${s}T00:00:00Z`);
const zeile = (spalten: object, werte: Record<string, Zellwert>) => Object.keys(spalten).map((k) => werte[k] ?? null);
const kopf = (spalten: Record<string, { titel: string; pflicht?: boolean }>) => Object.values(spalten).map((s) => s.titel + (s.pflicht ? " *" : ""));

const R = { nummer: "1", datum: tag("2026-03-16"), leistungVon: tag("2026-03-10"), kundennummer: "K-1" };
const K = { kundennummer: "K-1", name: "Muster GmbH", strasse: "Weg 1", plz: "01234", ort: "Stadt" };
const P = { nummer: "1", bezeichnung: "Workshop", menge: 2, einheit: "Tag", preis: 950 };

function mappe(r: Werte<typeof SPALTEN_RECHNUNGEN>[], p: Werte<typeof SPALTEN_POSITIONEN>[], k: Werte<typeof SPALTEN_KUNDEN>[] = [K]): Blatt[] {
  return [
    { sheet: "Anleitung", data: [["Text"]] },
    { sheet: "Kunden", data: [kopf(SPALTEN_KUNDEN), ...k.map((w) => zeile(SPALTEN_KUNDEN, w))] },
    { sheet: "Rechnungen", data: [kopf(SPALTEN_RECHNUNGEN), ...r.map((w) => zeile(SPALTEN_RECHNUNGEN, w))] },
    { sheet: "Positionen", data: [kopf(SPALTEN_POSITIONEN), ...p.map((w) => zeile(SPALTEN_POSITIONEN, w))] },
  ];
}
const lies = (r: Werte<typeof SPALTEN_RECHNUNGEN>[], p: Werte<typeof SPALTEN_POSITIONEN>[], k?: Werte<typeof SPALTEN_KUNDEN>[]) =>
  liesRechnungen(mappe(r, p, k), leereStammdaten());

describe("Excel-Import", () => {
  it("setzt Rechnungen aus den drei Blättern zusammen", () => {
    const e = lies([R, { ...R, nummer: "2" }], [P, { ...P, nummer: "2", preis: 85.5, einheit: "stunden", menge: 0.1 + 0.2 }, { ...P, bezeichnung: "Fahrt" }]);
    expect(e.allgemein).toEqual([]);
    expect(e.hinweise).toEqual([]);
    expect(e.rechnungen.map((x) => x.fehler)).toEqual([[], []]);
    expect(e.rechnungen[0]!.rechnung.positionen.map((p) => p.bezeichnung)).toEqual(["Workshop", "Fahrt"]);
    expect(e.rechnungen[0]!.rechnung).toMatchObject({ datum: "2026-03-16", faelligAm: "2026-03-30" });
    expect(e.rechnungen[1]!.rechnung.positionen[0]).toMatchObject({ menge: 0.3, einheit: "Stunde", einzelpreisCent: 8550 });
  });

  it("überspringt Beispiel- und Leerzeilen, auch mit Formelergebnissen", () => {
    const e = lies([{ ...R, nummer: "BEISPIEL" }, { summe: 0, kundeName: "" }, R], [{ ...P, nummer: "BEISPIEL" }, { betrag: 0 }, P], [{ ...K, kundennummer: "BEISPIEL" }, {}, K]);
    expect(e.allgemein).toEqual([]);
    expect(e.rechnungen.map((x) => x.zeile)).toEqual([4]);
  });

  it("versteht Zahlen und Daten in verschiedener Form", () => {
    const e = lies(
      [{ ...R, nummer: 2026001, datum: "16.3.2026", kundennummer: 1001 }, { ...R, kundennummer: "k-2" }],
      [{ ...P, nummer: "2026001", preis: "1.250,50" }, P],
      [{ ...K, kundennummer: "1001", plz: 1234, land: "Österreich" }, { ...K, kundennummer: "K-2", plz: 1234 }],
    );
    expect(e.rechnungen[0]!.rechnung).toMatchObject({ nummer: "2026001", datum: "2026-03-16", kunde: { land: "AT", plz: "1234" } });
    expect(e.rechnungen[0]!.rechnung.positionen[0]!.einzelpreisCent).toBe(125050);
    expect(e.rechnungen[1]!.rechnung.kunde.plz).toBe("01234");
  });

  it("nutzt die gespeicherte Kundenliste, das Kundenblatt geht vor", () => {
    const gespeichert = { ...leererEntwurf().kunde, id: "1", name: "Stammkunde", strasse: "Allee 5", plz: "04109", ort: "Leipzig", land: "DE", kundennummer: "K-9" };
    const e = liesRechnungen(
      mappe([{ ...R, kundennummer: "K-9" }, { ...R, nummer: "2" }], [P, { ...P, nummer: "2" }]), leereStammdaten(), [gespeichert, { ...gespeichert, kundennummer: "K-1" }],
    );
    expect(e.rechnungen.map((x) => [x.fehler, x.rechnung.kunde.name])).toEqual([[[], "Stammkunde"], [[], "Muster GmbH"]]);
  });

  it("nennt Fehler zu Kunden an der richtigen Stelle", () => {
    const e = lies(
      ["K-1", "K-7", null, "K-2", "K-3"].map((kundennummer, i) => ({ ...R, nummer: String(i), kundennummer })),
      [0, 1, 2, 3, 4].map((i) => ({ ...P, nummer: String(i) })),
      [K, { ...K, kundennummer: "K-2", ort: null }, { ...K, kundennummer: "K-3", leitwegId: "Amt 40", email: "a1@example.org" }, { ...K, kundennummer: "k-1" }, { ...K, kundennummer: "unbenutzt", name: null }],
    );
    expect(e.rechnungen.map((x) => x.fehler)).toEqual([
      [{ ort: "Kunden, Zeile 2", meldung: "Kundennummer „K-1“ kommt mehrfach vor (auch in Zeile 5)." }],
      [{ ort: "Rechnungen, Zeile 3", meldung: "Die Kundennummer „K-7“ steht nicht im Blatt „Kunden“." }],
      [{ ort: "Rechnungen, Zeile 4", meldung: "Kundennummer fehlt." }],
      [{ ort: "Kunden, Zeile 3", meldung: "Ort fehlt." }],
      [],
    ]);
    expect(e.hinweise).toEqual(["Kunden, Zeile 4: „Amt 40“ hat nicht den Aufbau einer Leitweg-ID und wird als Käuferreferenz übernommen."]);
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
    expect(liesRechnungen([{ sheet: "Tabelle1", data: [] }], leereStammdaten()).allgemein).toHaveLength(3);
    const m = mappe([R], [P]);
    m[2]!.data[0]![5] = "Kundin";
    const e = liesRechnungen(m, leereStammdaten());
    expect(e.allgemein[0]!.meldung).toBe("Diese Spalten fehlen: „Kundennummer“.");
    m[2]!.data[0]![5] = "Kundennummer";
    m[2]!.data[0]!.push("Notiz");
    expect(liesRechnungen(m, leereStammdaten()).hinweise[0]).toContain("„Notiz“");
  });
});

describe("Storno und Korrektur im Import", () => {
  const D = tag("2026-04-01");
  const storno = { nummer: "2", datum: D, stornoZu: "1" };
  const kurz = (e: ReturnType<typeof lies>) => e.rechnungen.map((x) => [x.rechnung.nummer, x.fehler.map((f) => f.meldung), gesamtbetrag(x.rechnung), x.rechnung.bezug]);

  it("liest Rechnung, Storno und Korrektur in beliebiger Reihenfolge", () => {
    const e = lies([{ ...storno, freitext: "Falscher Preis" }, R, { ...R, nummer: "3", datum: D, ersetzt: "1" }], [P, { ...P, nummer: "3", preis: 900 }]);
    expect(e.allgemein).toEqual([]);
    expect(kurz(e)).toEqual([
      ["2", [], -190000, { art: "storno", nummer: "1", datum: "2026-03-16" }],
      ["1", [], 190000, undefined],
      ["3", [], 180000, { art: "korrektur", nummer: "1", datum: "2026-03-16" }],
    ]);
    expect(e.rechnungen[0]!.rechnung).toMatchObject({ kunde: { name: "Muster GmbH" }, rahmen: { freitext: "Grund: Falscher Preis" } });
  });

  it("storniert, was erzeugt wurde, nicht was jetzt in der Datei steht", () => {
    const verzeichnis = verzeichne([], lies([R], [P]).rechnungen.map((r) => r.rechnung), "2026-03-16");
    const m = mappe([R, storno], [{ ...P, preis: 1 }], [{ ...K, strasse: "Neuer Weg 9" }]);
    const s = liesRechnungen(m, leereStammdaten(), [], verzeichnis).rechnungen[1]!;
    expect(s.fehler).toEqual([]);
    expect([gesamtbetrag(s.rechnung), s.rechnung.kunde.strasse]).toEqual([-190000, "Weg 1"]);
  });

  it("erklärt Fehler", () => {
    const e = lies(
      [R, storno, { ...storno, nummer: "3" }, { ...storno, nummer: "4", stornoZu: "99" }, { ...storno, nummer: "5", stornoZu: "2" },
        { ...R, nummer: "6", ersetzt: "7" }, { ...R, nummer: "7" }, { ...storno, nummer: "8", stornoZu: "7", datum: tag("2026-01-01") }, { ...R, nummer: "9", ersetzt: "6" }],
      ["1", "6", "7", "8", "9"].map((nummer) => ({ ...P, nummer })),
    );
    expect(e.rechnungen.map((x) => x.fehler.map((f) => f.meldung))).toEqual([
      [],
      ["Rechnung „1“ wird mehrfach storniert."],
      ["Rechnung „1“ wird mehrfach storniert."],
      ["Die zu stornierende Rechnung „99“ ist nicht bekannt."],
      ["„2“ ist selbst ein Storno."],
      [],
      [],
      ["Ein Storno braucht keine Zeilen im Blatt „Positionen“. Die Positionen kommen aus Rechnung 7.", "Rechnungsdatum liegt vor dem Datum der ursprünglichen Rechnung."],
      ["Die ersetzte Rechnung „6“ ist noch nicht storniert."],
    ]);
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
    for (const b of blaetter) for (const z of b.data) z.forEach((w, i) => w === "BEISPIEL" && (z[i] = "1"));
    const { rechnungen } = liesRechnungen(blaetter, leereStammdaten());
    expect(rechnungen.map((r) => r.fehler)).toEqual([[]]);
  });
  it("hat ein leeres Blatt „Ich“, das nichts übernimmt", async () => {
    const blaetter = (await readXlsx(new Blob([readFileSync(new URL("../public/Rechnungsvorlage.xlsx", import.meta.url))]))) as Blatt[];
    expect(blaetter.some((b) => b.sheet === "Ich")).toBe(true);
    expect(liesEigeneDaten(blaetter)).toBeUndefined();
  });
});

describe("Blatt „Ich“", () => {
  const ich = (data: Zellwert[][]) => liesEigeneDaten([{ sheet: "Ich", data }]);

  it("fehlt oder ist leer: es gelten die Daten der Webseite", () => {
    expect(liesEigeneDaten([{ sheet: "Kunden", data: [] }])).toBeUndefined();
    expect(ich([["Angabe", "Wert", "Hinweis"], ["Name oder Firma", null, "Pflicht"], ["IBAN *", "", "Pflicht"]])).toBeUndefined();
  });

  it("liest Bezeichnung und Wert nebeneinander, auch unter anderen Namen", () => {
    expect(ich([
      ["Meine Daten"],
      ["Angabe", "Wert"],
      ["Name", "Alex Beispiel"],
      ["Strasse", "Weg 1"],
      [null, "Postleitzahl", 1234, "Stadt", "Ort A"],
      ["Land", "Deutschland"],
      ["Steuer-Nr.", "12/345/67890"],
      ["IBAN", "de89 3704 0044 0532 0130 00"],
      ["Zahlungsziel", 30],
      ["Tel.", "+49 30 000000"],
      ["E-Mail-Adresse", "alex@example.com"],
      ["Website", null],
    ])).toEqual({
      daten: {
        name: "Alex Beispiel", strasse: "Weg 1", plz: "01234", ort: "Ort A", land: "DE", steuernummer: "12/345/67890",
        iban: "DE89 3704 0044 0532 0130 00", zahlungszielTage: "30", telefon: "+49 30 000000", email: "alex@example.com",
      },
      hinweise: [],
    });
  });

  it("liest Überschriften mit den Werten darunter", () => {
    expect(ich([["Name", "Straße", "PLZ", "Ort", "IBAN"], ["Alex Beispiel", "Weg 1", "12345", "Ort A", "DE89370400440532013000"]])?.daten).toEqual({
      name: "Alex Beispiel", strasse: "Weg 1", plz: "12345", ort: "Ort A", iban: "DE89370400440532013000",
    });
  });

  it("meldet unbekannte und widersprüchliche Angaben", () => {
    expect(ich([["Name", "A"], ["Geburtstag", "1.1.2000"], ["Firma", "B"], ["Name", "A"]])).toEqual({
      daten: { name: "A" },
      hinweise: ["Blatt „Ich“: Diese Angaben stehen mehrfach mit verschiedenen Werten, die erste gilt: „Name oder Firma“.", "Blatt „Ich“: Diese Angaben kennt der Import nicht: „Geburtstag“."],
    });
  });
});
