import { describe, expect, it } from "vitest";
import beispiel from "../beispiele/workshop.json" with { type: "json" };
import {
  dateiname, erzeugeRechnung, erzeugeXml, gesamtbetrag, positionsbetrag, pruefeRechnung,
  centAlsDezimal, RechnungUngueltig, storniere, ZeichenFehlt, type Rechnung,
} from "../src/kern/index.ts";
import jsQR from "jsqr";
import { girocodeInhalt, girocodeRaster } from "../src/kern/girocode.ts";
import { istDatum, istIban } from "../src/kern/pruefung.ts";
import { schriften } from "../scripts/schriften.ts";

const rechnung = (aenderung: Partial<Rechnung> = {}): Rechnung => ({ ...structuredClone(beispiel as Rechnung), ...aenderung });
const pos = (menge: number, einzelpreisCent: number) => ({ bezeichnung: "x", menge, einheit: "Stück" as const, einzelpreisCent });

describe("Berechnung", () => {
  it("rundet kaufmännisch ohne Gleitkommafehler", () => {
    expect(positionsbetrag(pos(1.005, 10000))).toBe(10050);
    expect(positionsbetrag(pos(0.5, 1))).toBe(1);
    expect(positionsbetrag(pos(0.333, 100))).toBe(33);
    expect(positionsbetrag(pos(3, 1990))).toBe(5970);
  });
  it("summiert die gerundeten Positionen", () => {
    expect(gesamtbetrag(rechnung())).toBe(190000 + 29750 + 17940 + 5520);
  });
});

describe("Prüfung", () => {
  const felder = (r: Rechnung) => pruefeRechnung(r).map((f) => f.feld);

  it("akzeptiert das Beispiel", () => expect(felder(rechnung())).toEqual([]));
  it("erkennt fehlende und falsche Angaben", () => {
    expect(felder(rechnung({ nummer: " " }))).toEqual(["nummer"]);
    expect(felder(rechnung({ datum: "2026-02-30" }))).toContain("datum");
    expect(felder(rechnung({ leistungBis: "2026-12-01" }))).toEqual(["leistungBis"]);
    expect(felder(rechnung({ faelligAm: "2026-12-01" }))).toEqual(["faelligAm"]);
    expect(felder(rechnung({ positionen: [] }))).toEqual(["positionen"]);
    expect(felder(rechnung({ positionen: [pos(0, 100), pos(1.2345, 100), pos(1, 1.5)] }))).toEqual([
      "positionen[0].menge", "positionen[1].menge", "positionen[2].einzelpreisCent",
    ]);
    const r = rechnung();
    delete r.verkaeufer.steuernummer;
    expect(felder(r)).toEqual(["verkaeufer.steuernummer"]);
  });
  it("prüft IBAN und Datum", () => {
    expect(istIban("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(istIban("DE88 3704 0044 0532 0130 00")).toBe(false);
    expect(istDatum("2028-02-29")).toBe(true);
    expect(istDatum("01.02.2026")).toBe(false);
  });
});

describe("Erzeugung", () => {
  it("lehnt ungültige Rechnungen ab", async () => {
    await expect(erzeugeRechnung(rechnung({ nummer: "" }), schriften)).rejects.toThrow(RechnungUngueltig);
  });
  it("meldet Zeichen, die die Schrift nicht kennt", async () => {
    await expect(erzeugeRechnung(rechnung({ rahmen: { freitext: "Danke 🎉" } }), schriften)).rejects.toThrow(ZeichenFehlt);
  });
  it("maskiert Sonderzeichen im XML", () => {
    const r = rechnung();
    r.kunde.name = `A & B <GmbH>`;
    expect(erzeugeXml(r)).toContain("<ram:Name>A &amp; B &lt;GmbH&gt;</ram:Name>");
  });
  it("ist bei gleicher Eingabe reproduzierbar", async () => {
    const zeit = new Date("2026-12-16T10:00:00Z");
    expect(await erzeugeRechnung(rechnung(), schriften, zeit)).toEqual(await erzeugeRechnung(rechnung(), schriften, zeit));
  });
  it("bildet sichere Dateinamen", () => {
    expect(dateiname(rechnung({ nummer: "2026/07 ä" }))).toBe("Rechnung_2026-07-ä.pdf");
  });
});

describe("GiroCode", () => {
  it("enthält die Überweisungsdaten nach EPC069-12", () => {
    const r = rechnung();
    r.verkaeufer.bic = "cobadeffxxx";
    expect(girocodeInhalt(r)!.split("\n")).toEqual([
      "BCD", "002", "1", "SCT", "COBADEFFXXX", "Alex Beispiel", "DE89370400440532013000", "EUR2432.10", "", "", "2026-001",
    ]);
  });
  it("entfällt ohne Zahlbetrag und bei überlangem Inhalt", () => {
    expect(girocodeInhalt(rechnung({ positionen: [pos(1, 0)] }))).toBeUndefined();
    const r = rechnung({ nummer: "ü".repeat(140) });
    r.verkaeufer.name = "ü".repeat(70);
    expect(girocodeInhalt(r)).toBeUndefined();
  });
  it("ist für einen fremden Leser lesbar, auch mit Umlauten", () => {
    const r = rechnung();
    r.verkaeufer.name = "Jürgen Größe & Söhne";
    const raster = girocodeRaster(girocodeInhalt(r)!);
    const [rand, punkt] = [4, 4];
    const breite = (raster.length + 2 * rand) * punkt;
    const bild = new Uint8ClampedArray(breite * breite * 4).fill(255);
    for (let y = 0; y < breite; y++)
      for (let x = 0; x < breite; x++)
        if (raster[Math.floor(y / punkt) - rand]?.[Math.floor(x / punkt) - rand]) bild.fill(0, (y * breite + x) * 4, (y * breite + x) * 4 + 3);
    const gelesen = jsQR(bild, breite, breite)!;
    expect(new TextDecoder().decode(new Uint8Array(gelesen.binaryData))).toBe(girocodeInhalt(r));
  });
});

describe("Storno", () => {
  const angaben = { nummer: "2026-002", datum: "2026-12-20", grund: "Falscher Betrag" };
  it("hebt die Rechnung auf den Cent genau auf", () => {
    const r = rechnung({ positionen: [pos(0.5, 1), pos(1.005, 99), pos(3, 0)] });
    const s = storniere(r, angaben);
    expect(gesamtbetrag(s)).toBe(-gesamtbetrag(r));
    expect(pruefeRechnung(s)).toEqual([]);
    expect(dateiname(s)).toBe("Stornorechnung_2026-002.pdf");
    expect(girocodeInhalt(s)).toBeUndefined();
  });
  it("schreibt negative Beträge richtig", () =>
    expect([-12345, -5, -100, 0, 5].map(centAlsDezimal)).toEqual(["-123.45", "-0.05", "-1.00", "0.00", "0.05"]));
  it("prüft Nummer, Datum und Vorzeichen", () => {
    const felder = (r: Rechnung) => pruefeRechnung(r).map((f) => f.feld);
    expect(felder(storniere(rechnung(), { ...angaben, nummer: "2026-001" }))).toEqual(["nummer"]);
    expect(felder(storniere(rechnung(), { ...angaben, datum: "2026-12-15" }))).toEqual(["datum"]);
    expect(felder({ ...storniere(rechnung(), angaben), positionen: [pos(1, 1)] })).toEqual(["positionen[0].menge"]);
    expect(felder(rechnung({ positionen: [pos(-1, 1)] }))).toEqual(["positionen[0].menge"]);
  });
});
