import { describe, expect, it } from "vitest";
import { check } from "@stafyniaksacha/facturx";
import beispiel from "../beispiele/workshop.json" with { type: "json" };
import { EINHEITEN, erzeugeRechnung, erzeugeXml, type Einheit, type Rechnung } from "../src/kern/index.ts";
import { schriften } from "../scripts/schriften.ts";
import { pruefeDatei } from "../scripts/pruefer.ts";

const basis = beispiel as Rechnung;
const faelle: Record<string, (r: Rechnung) => void> = {
  "Workshop über mehrere Tage": () => {},
  "einzelner Leistungstag": (r) => void delete r.leistungBis,
  "nur Pflichtangaben": (r) => {
    delete r.rahmen;
    delete r.leistungBis;
    const { name, strasse, plz, ort, land } = r.kunde;
    r.kunde = { name, strasse, plz, ort, land };
    const v = r.verkaeufer;
    r.verkaeufer = { name: v.name, strasse: v.strasse, plz: v.plz, ort: v.ort, land: v.land, steuernummer: v.steuernummer, iban: v.iban };
  },
  "nur USt-IdNr., alle Zusatzfelder": (r) => {
    delete r.verkaeufer.steuernummer;
    Object.assign(r.verkaeufer, { ustIdNr: "DE 123456789", bic: "COBADEFFXXX", webseite: "example.com" });
    r.kunde.ustIdNr = "DE987654321";
    r.rahmen!.bestellnummer = "PO-4711";
  },
  "Kunde in Österreich": (r) => void Object.assign(r.kunde, { land: "AT", plz: "1010", ort: "Wien" }),
  "viele Positionen, lange Texte, alle Einheiten": (r) => {
    const einheiten = Object.keys(EINHEITEN) as Einheit[];
    r.positionen = Array.from({ length: 60 }, (_, i) => ({
      bezeichnung: `Leistung ${i + 1} mit einer etwas längeren Bezeichnung, die umbricht`,
      beschreibung: i % 7 === 0 ? "Ausführliche Beschreibung & Details <intern>. ".repeat(i === 7 ? 60 : 3) : undefined,
      menge: i / 4 + 0.125,
      einheit: einheiten[i % einheiten.length]!,
      einzelpreisCent: 1999 + i,
    }));
    r.rahmen!.freitext = `Erste Zeile\nZweite Zeile\n\n${"Donaudampfschifffahrtsgesellschaft".repeat(8)}`;
  },
  "kostenlose Leistung": (r) => {
    r.positionen = [{ bezeichnung: "Kennenlerntermin", menge: 1, einheit: "Pauschale", einzelpreisCent: 0 }];
  },
};

describe("Konformität (offizielle Regeln und veraPDF)", () => {
  it.each(Object.entries(faelle))("%s", async (_name, aendere) => {
    const r = structuredClone(basis);
    aendere(r);
    const { xml, schema, regeln, regelnGeprueft, pdfa, gueltig } = await pruefeDatei(await erzeugeRechnung(r, schriften));
    expect({ schema, regeln, pdfa }).toEqual({ schema: [], regeln: [], pdfa: [] });
    expect(regelnGeprueft).toBe(true);
    expect(gueltig).toBe(true);
    // Das Auslesewerkzeug formatiert das XML neu, deshalb Vergleich ohne Kopfzeile und Einrückung
    const kompakt = (x: string) => x.replace(/^<\?xml.*?\?>/, "").replace(/>\s+</g, "><").trim();
    expect(kompakt(xml)).toBe(kompakt(erzeugeXml(r)));
  });

  it("Gegenprobe: der Prüfer erkennt Fehler", async () => {
    const pruefe = (xml: string) => check({ xml, flavor: "facturx", level: "en16931", schematron: true });
    const xml = erzeugeXml(basis);
    const falscheSumme = await pruefe(xml.replace(/<ram:GrandTotalAmount>[^<]+/, "<ram:GrandTotalAmount>1.00"));
    expect(falscheSumme.schematronValid).toBe(false);
    const ohneKennung = await pruefe(xml.replace(/<ram:SellerTradeParty><ram:ID>[^<]+<\/ram:ID>/, "<ram:SellerTradeParty>"));
    expect(ohneKennung.schematronErrors?.map((f) => f.id)).toContain("BR-CO-26");
    const ohneNummer = await pruefe(xml.replace(/<rsm:ExchangedDocument><ram:ID>[^<]+<\/ram:ID>/, "<rsm:ExchangedDocument>"));
    expect(ohneNummer.valid).toBe(false);
  });
});
