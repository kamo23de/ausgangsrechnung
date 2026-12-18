/** Erzeugt public/Rechnungsvorlage.xlsx aus den Spaltendefinitionen des Imports. */
import { writeFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import writeXlsx from "write-excel-file/node";
import { EINHEITEN } from "../src/kern/modell.ts";
import { LAENDER } from "../src/formular/laender.ts";
import {
  ANGABEN_ICH, BLATT_ICH, BLATT_KUNDEN, BLATT_POSITIONEN, BLATT_RECHNUNGEN, SPALTEN_KUNDEN, SPALTEN_POSITIONEN, SPALTEN_RECHNUNGEN, type Spalte,
} from "../src/import/spalten.ts";

const ZEILEN = { kunden: 300, rechnungen: 1000, positionen: 3000 };
const FORMAT = { text: "@", land: "@", einheit: "@", datum: "dd.mm.yyyy", zahl: "General", geld: '#,##0.00 "€"', formel: '#,##0.00 "€"' };
const GRUEN = "#17594A";
const einheiten = Object.keys(EINHEITEN);

const buchstabe = (i: number) => String.fromCharCode(65 + i);
const spalteVon = (spalten: Record<string, Spalte>, schluessel: string) => buchstabe(Object.keys(spalten).indexOf(schluessel));

type Zelle = Record<string, unknown> | null;

function blatt(spalten: Record<string, Spalte>, zeilen: number, formel: (zeile: number, schluessel: string) => string): Zelle[][] {
  const liste = Object.values(spalten);
  const kopf = liste.map((s) => ({
    value: s.pflicht ? `${s.titel} *` : s.titel,
    type: String, fontWeight: "bold", textColor: "#FFFFFF", backgroundColor: s.art === "formel" ? "#59615F" : GRUEN, height: 24, alignVertical: "center",
  }));
  const zeile = (nr: number, beispiel: boolean): Zelle[] =>
    Object.entries(spalten).map(([k, s]) => {
      const stil = {
        format: FORMAT[s.art],
        ...(beispiel ? { fontStyle: "italic", textColor: "#6B7371", backgroundColor: "#F1F3F2" } : {}),
        ...(s.art === "formel" ? { backgroundColor: "#F1F3F2" } : {}),
      };
      if (s.art === "formel") return { ...stil, type: "Formula", value: formel(nr, k) };
      // Auch leere Zellen brauchen einen Typ, der zum Format passt
      const typ = s.art === "datum" ? Date : s.art === "zahl" || s.art === "geld" ? Number : String;
      if (!beispiel || s.beispiel === "") return { ...stil, type: typ };
      if (s.art === "datum") return { ...stil, type: typ, value: new Date(`${s.beispiel}T00:00:00Z`) };
      return { ...stil, type: typ, value: s.beispiel };
    });
  return [kopf, ...Array.from({ length: zeilen }, (_, i) => zeile(i + 2, i === 0))];
}

const p = (k: keyof typeof SPALTEN_POSITIONEN) => spalteVon(SPALTEN_POSITIONEN, k);
const r = (k: keyof typeof SPALTEN_RECHNUNGEN) => spalteVon(SPALTEN_RECHNUNGEN, k);
const k = (s: keyof typeof SPALTEN_KUNDEN) => spalteVon(SPALTEN_KUNDEN, s);
const bis = ZEILEN.positionen + 1;
const kundenspalte = (s: keyof typeof SPALTEN_KUNDEN) => `${BLATT_KUNDEN}!$${k(s)}$2:$${k(s)}$${ZEILEN.kunden + 1}`;

const kunden = blatt(SPALTEN_KUNDEN, ZEILEN.kunden, () => "");

const rechnungen = blatt(
  SPALTEN_RECHNUNGEN, ZEILEN.rechnungen,
  (z, schluessel) => {
    const zelle = (s: keyof typeof SPALTEN_RECHNUNGEN) => `${r(s)}${z}`;
    const spalte = (s: keyof typeof SPALTEN_RECHNUNGEN) => `$${r(s)}$2:$${r(s)}$${ZEILEN.rechnungen + 1}`;
    if (schluessel === "kundeName") {
      const name = (nr: string) => `IFERROR(INDEX(${kundenspalte("name")},MATCH(${nr},${kundenspalte("kundennummer")},0)),"nicht gefunden")`;
      // Ein Storno hat denselben Kunden wie die ursprüngliche Rechnung.
      const ausOriginal = name(`INDEX(${spalte("kundennummer")},MATCH(${zelle("stornoZu")},${spalte("nummer")},0))`);
      return `=IF(${zelle("kundennummer")}<>"",${name(zelle("kundennummer"))},IF(${zelle("stornoZu")}="","",${ausOriginal}))`;
    }
    // SUMPRODUCT statt SUMIF: SUMIF würde Nummern wie "2026-1" als Datum deuten und verwechseln.
    const summe = (nr: string) =>
      `SUMPRODUCT(--(${BLATT_POSITIONEN}!$${p("nummer")}$2:$${p("nummer")}$${bis}=${nr}),${BLATT_POSITIONEN}!$${p("betrag")}$2:$${p("betrag")}$${bis})`;
    return `=IF(${zelle("nummer")}="","",IF(${zelle("stornoZu")}="",${summe(zelle("nummer"))},-${summe(zelle("stornoZu"))}))`;
  },
);
const positionen = blatt(
  SPALTEN_POSITIONEN, ZEILEN.positionen,
  (z) => `=IF(OR(${p("menge")}${z}="",${p("preis")}${z}=""),"",ROUND(${p("menge")}${z}*${p("preis")}${z},2))`,
);

const absatz = (value: string, stil = {}): Zelle[] => [{ value, type: String, wrap: true, alignVertical: "top", ...stil }];
const anleitung = [
  absatz("Rechnungsvorlage für den Excel-Import", { fontWeight: "bold", fontSize: 16, height: 28 }),
  absatz("Erzeugt ZUGFeRD-Rechnungen für Kleinunternehmer nach § 19 UStG, ohne Umsatzsteuer."),
  absatz(""),
  absatz("So füllst du die Vorlage aus", { fontWeight: "bold", fontSize: 13 }),
  absatz(`1. Blatt „${BLATT_ICH}“, freiwillig: deine eigenen Daten. Beim Import kommen die ausgefüllten Angaben in „Meine Daten“ auf der Webseite. Bleibt das Blatt leer, gelten die Daten der Webseite.`),
  absatz(`2. Blatt „${BLATT_KUNDEN}“: eine Zeile je Kunde mit einer eindeutigen Kundennummer.`),
  absatz(`3. Blatt „${BLATT_RECHNUNGEN}“: eine Zeile je Rechnung. Vom Kunden trägst du nur die Kundennummer ein, der Name erscheint von selbst.`),
  absatz(`4. Blatt „${BLATT_POSITIONEN}“: eine Zeile je Position. Die Rechnungsnummer verbindet sie mit der Rechnung.`),
  absatz("5. Datei speichern und auf der Webseite unter „Excel-Import“ auswählen."),
  absatz(""),
  absatz("Gut zu wissen", { fontWeight: "bold", fontSize: 13 }),
  absatz("Spalten mit * sind Pflicht. Graue Spalten rechnen von selbst, dort bitte nichts eintragen."),
  absatz("Die kursiven Zeilen mit der Nummer BEISPIEL zeigen nur das Format. Sie werden nicht eingelesen und können gelöscht werden."),
  absatz("Du kannst eine Datei über mehrere Jahre führen. Beim Import wählst du das Jahr, und bereits erzeugte Rechnungen werden übersprungen."),
  absatz("Zieht ein Kunde um, änderst du die Anschrift im Kundenblatt. Bereits verschickte Rechnungen solltest du danach nicht neu erzeugen, denn sie bekämen die neue Anschrift."),
  absatz("Behörden: Trage im Kundenblatt die Leitweg-ID ein, die dir die Behörde mit dem Auftrag nennt. Dann entsteht eine XRechnung (XML) statt einer ZUGFeRD-PDF. Dafür brauchst du unter „Meine Daten“ auch Ansprechperson, Telefon und E-Mail."),
  absatz("„Leistungsende“ ist nur für mehrtägige Leistungen gedacht."),
  absatz("Bleibt „Fällig am“ leer, gilt dein Zahlungsziel von der Webseite."),
  absatz("Storno: Lösche oder ändere eine verschickte Rechnung nicht. Lege eine neue Zeile mit eigener Rechnungsnummer und Datum an und trage unter „Storno zu“ die Nummer der fehlerhaften Rechnung ein. Mehr ist nicht nötig, „Freitext“ kann den Grund nennen. Die Summe wird negativ."),
  absatz("Korrektur: Stelle nach dem Storno eine vollständige neue Rechnung mit eigener Nummer und eigenen Positionen aus. Unter „Ersetzt Rechnung“ steht die Nummer der stornierten Rechnung."),
  absatz("„Lieferantennummer“ im Kundenblatt ist die Nummer, unter der dich der Kunde führt. Manche Behörden verlangen sie."),
  absatz(`Die Formeln reichen für ${ZEILEN.kunden} Kunden, ${ZEILEN.rechnungen} Rechnungen und ${ZEILEN.positionen} Positionen. Weitere Zeilen werden trotzdem eingelesen.`),
];
const ich = [
  ["Angabe", "Wert", "Hinweis"].map((value) => ({
    value, type: String, fontWeight: "bold", textColor: "#FFFFFF", backgroundColor: GRUEN, height: 24, alignVertical: "center",
  })),
  ...Object.values(ANGABEN_ICH).map((a) => [
    { value: a.titel, type: String },
    { type: String, format: "@" },
    a.hinweis ? { value: a.hinweis, type: String, fontStyle: "italic", textColor: "#6B7371" } : null,
  ]),
];
const landZeile = Object.keys(ANGABEN_ICH).indexOf("land") + 2;

const listen = [
  [{ value: "Einheiten", type: String, fontWeight: "bold" }, { value: "Länder", type: String, fontWeight: "bold" }],
  ...LAENDER.map(([, land], i) => [einheiten[i] ? { value: einheiten[i], type: String } : null, { value: land, type: String }]),
];

const breiten = (spalten: Record<string, Spalte>) => Object.values(spalten).map((s) => ({ width: s.breite }));
const datei = await writeXlsx(
  [
    { sheet: "Anleitung", data: anleitung, columns: [{ width: 100 }], showGridLines: false },
    { sheet: BLATT_ICH, data: ich, columns: [{ width: 26 }, { width: 36 }, { width: 40 }], stickyRowsCount: 1 },
    { sheet: BLATT_KUNDEN, data: kunden, columns: breiten(SPALTEN_KUNDEN), stickyRowsCount: 1, stickyColumnsCount: 1, orientation: "landscape" },
    { sheet: BLATT_RECHNUNGEN, data: rechnungen, columns: breiten(SPALTEN_RECHNUNGEN), stickyRowsCount: 1, stickyColumnsCount: 1, orientation: "landscape" },
    { sheet: BLATT_POSITIONEN, data: positionen, columns: breiten(SPALTEN_POSITIONEN), stickyRowsCount: 1, stickyColumnsCount: 1, orientation: "landscape" },
    { sheet: "Listen", data: listen, columns: [{ width: 16 }, { width: 24 }] },
  ] as never,
  { fontFamily: "Arial", fontSize: 11 } as never,
).toBuffer();

// Auswahllisten und Eingabeprüfungen kennt die Bibliothek nicht, sie werden im Blatt-XML ergänzt.
const regel = (art: string, bereich: string, formeln: string, titel: string, text: string) =>
  `<dataValidation ${art} allowBlank="1" showErrorMessage="1" errorTitle="${titel}" error="${text}" sqref="${bereich}">${formeln}</dataValidation>`;
const liste = (bereich: string, quelle: string, text: string) => regel('type="list"', bereich, `<formula1>${quelle}</formula1>`, "Bitte auswählen", text);
const bereich = (s: string, zeilen: number) => `${s}2:${s}${zeilen + 1}`;
const pruefungen: Record<string, string[]> = {
  "xl/worksheets/sheet2.xml": [
    liste(`B${landZeile}`, `Listen!$B$2:$B$${LAENDER.length + 1}`, "Bitte ein Land aus der Liste wählen oder leer lassen."),
  ],
  "xl/worksheets/sheet3.xml": [
    liste(bereich(k("land"), ZEILEN.kunden), `Listen!$B$2:$B$${LAENDER.length + 1}`, "Bitte ein Land aus der Liste wählen."),
  ],
  "xl/worksheets/sheet4.xml": [
    regel(
      'type="date" operator="greaterThan"',
      (["datum", "leistungVon", "leistungBis", "faelligAm"] as const).map((k) => bereich(r(k), ZEILEN.rechnungen)).join(" "),
      "<formula1>36526</formula1>", "Kein Datum", "Bitte ein Datum eingeben, z. B. 16.03.2026.",
    ),
    // Die Liste endet beim letzten Kunden. Nur eine Warnung, weil auch auf der Webseite gespeicherte Kunden gültig sind.
    regel(
      'type="list" errorStyle="warning"', bereich(r("kundennummer"), ZEILEN.rechnungen),
      `<formula1>OFFSET(${BLATT_KUNDEN}!$A$2,0,0,MAX(1,COUNTA(${kundenspalte("kundennummer")})),1)</formula1>`,
      "Unbekannte Kundennummer", `Diese Kundennummer steht nicht im Blatt „${BLATT_KUNDEN}“.`,
    ),
  ],
  "xl/worksheets/sheet5.xml": [
    liste(bereich(p("einheit"), ZEILEN.positionen), `Listen!$A$2:$A$${einheiten.length + 1}`, "Bitte eine Einheit aus der Liste wählen."),
    regel('type="decimal" operator="greaterThan"', bereich(p("menge"), ZEILEN.positionen), "<formula1>0</formula1>", "Keine Zahl", "Die Menge muss eine Zahl größer als 0 sein."),
    regel('type="decimal" operator="greaterThanOrEqual"', bereich(p("preis"), ZEILEN.positionen), "<formula1>0</formula1>", "Kein Betrag", "Bitte einen Betrag in Euro eingeben, z. B. 85,50."),
  ],
};
const teile = unzipSync(new Uint8Array(datei));
for (const [pfad, regeln] of Object.entries(pruefungen)) {
  const xml = strFromU8(teile[pfad]!);
  const neu = xml.replace(/(<\/sheetData>)/, `$1<dataValidations count="${regeln.length}">${regeln.join("")}</dataValidations>`);
  if (neu === xml) throw new Error(`${pfad}: Einfügestelle nicht gefunden`);
  teile[pfad] = strToU8(neu);
}
// Formeln stehen in der Datei ohne "="; Excel soll sie beim Öffnen berechnen.
for (const pfad of Object.keys(pruefungen)) teile[pfad] = strToU8(strFromU8(teile[pfad]!).replaceAll("<f>=", "<f>"));
const mappe = strFromU8(teile["xl/workbook.xml"]!);
if (!mappe.includes("<calcPr/>")) throw new Error("workbook.xml: <calcPr/> nicht gefunden");
teile["xl/workbook.xml"] = strToU8(mappe.replace("<calcPr/>", '<calcPr calcId="191029" fullCalcOnLoad="1"/>'));

writeFileSync("public/Rechnungsvorlage.xlsx", zipSync(teile, { level: 9, mtime: new Date("2026-01-01T12:00:00Z") }));
console.log("public/Rechnungsvorlage.xlsx erzeugt");
