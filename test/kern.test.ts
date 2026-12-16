import { describe, expect, it } from "vitest";
import beispiel from "../beispiele/workshop.json" with { type: "json" };
import {
  dateiname, erzeugeRechnung, erzeugeXml, gesamtbetrag, positionsbetrag, pruefeRechnung,
  RechnungUngueltig, ZeichenFehlt, type Rechnung,
} from "../src/kern/index.ts";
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
