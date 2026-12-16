import { beforeEach, describe, expect, it, vi } from "vitest";
import { pruefeRechnung } from "../src/kern/pruefung.ts";
import { faelligkeit, heutigesDatum, leererEntwurf, leereStammdaten, leseCent, leseZahl, zuRechnung } from "../src/formular/entwurf.ts";
import { ladeEntwurf, ladeStammdaten, speichere } from "../src/formular/speicher.ts";

describe("Zahleneingabe", () => {
  it.each([
    ["85", 85], ["3,5", 3.5], ["1.234,56", 1234.56], ["1.234", 1234], ["12.50", 12.5], [" 85,00 € ", 85], ["1.000.000", 1000000],
  ])("liest %s", (eingabe, zahl) => expect(leseZahl(eingabe)).toBe(zahl));
  it.each(["", "abc", "-5", "1,2,3", "1.23,4", "5,"])("lehnt „%s“ ab", (eingabe) => expect(leseZahl(eingabe)).toBeNaN());
  it("liest Cent genau und rundet nicht still", () => {
    expect(leseCent("19,99")).toBe(1999);
    expect(leseCent("1.234,10")).toBe(123410);
    expect(leseCent("0,305")).toBeNaN();
  });
});

describe("Entwurf", () => {
  it("berechnet die Fälligkeit, solange keine eingetragen ist", () => {
    const e = leererEntwurf("2026-12-20");
    const s = leereStammdaten();
    expect(faelligkeit(e, s)).toBe("2027-01-03");
    expect(faelligkeit({ ...e, faelligAm: "2026-12-24" }, s)).toBe("2026-12-24");
    expect(faelligkeit(e, { ...s, zahlungszielTage: "bald" })).toBe("");
  });
  it("nutzt das Datum der Ortszeit", () => expect(heutigesDatum(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05"));
  it("meldet im leeren Formular die fehlenden Angaben, ohne abzustürzen", () => {
    const felder = pruefeRechnung(zuRechnung(leererEntwurf(), leereStammdaten())).map((f) => f.feld);
    expect(felder).toEqual(expect.arrayContaining([
      "nummer", "leistungVon", "verkaeufer.name", "verkaeufer.steuernummer", "verkaeufer.iban", "kunde.name",
      "positionen[0].bezeichnung", "positionen[0].einzelpreisCent",
    ]));
  });
});

describe("Speicher", () => {
  let ablage: Map<string, string>;
  beforeEach(() => {
    ablage = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => ablage.get(k) ?? null,
      setItem: (k: string, v: string) => void ablage.set(k, v),
    });
  });
  it("stellt den Entwurf wieder her", () => {
    const e = leererEntwurf();
    e.nummer = "7";
    e.kunde.name = "Test";
    e.positionen[0]!.preis = "12,50";
    speichere("entwurf", e);
    expect(ladeEntwurf()).toEqual(e);
  });
  it("übersteht beschädigte und veraltete Daten", () => {
    ablage.set("ausgangsrechnung.stammdaten", "{kaputt");
    ablage.set("ausgangsrechnung.entwurf", JSON.stringify({ nummer: 5, kunde: null, positionen: [{ einheit: "Elle" }, null] }));
    expect(ladeStammdaten()).toEqual(leereStammdaten());
    const e = ladeEntwurf();
    expect(e.nummer).toBe("");
    expect(e.positionen.map((p) => p.einheit)).toEqual(["Pauschale", "Pauschale"]);
  });
});
