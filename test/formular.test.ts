import { beforeEach, describe, expect, it, vi } from "vitest";
import { pruefeRechnung } from "../src/kern/pruefung.ts";
import { korrekturEntwurf, faelligkeit, heutigesDatum, leererEntwurf, leereStammdaten, leseCent, leseZahl, zuRechnung } from "../src/formular/entwurf.ts";
import { findeKunde, istUnveraendert, speichereKunde } from "../src/formular/kunden.ts";
import { erstelleSicherung, lade, liesSicherung, speichere, stelleWiederHer } from "../src/formular/speicher.ts";
import { findeFolge, findeKonflikt, naechsteNummer, verzeichne, type Eintrag } from "../src/formular/verzeichnis.ts";
import beispiel from "../beispiele/workshop.json" with { type: "json" };
import { storniere, type Rechnung } from "../src/kern/modell.ts";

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
    expect(lade("entwurf")).toEqual(e);
  });
  it("übersteht beschädigte und veraltete Daten", () => {
    ablage.set("ausgangsrechnung.stammdaten", "{kaputt");
    ablage.set("ausgangsrechnung.entwurf", JSON.stringify({ nummer: 5, kunde: null, positionen: [{ einheit: "Elle" }, null] }));
    expect(lade("stammdaten")).toEqual(leereStammdaten());
    const e = lade("entwurf");
    expect(e.nummer).toBe("");
    expect(e.positionen.map((p) => p.einheit)).toEqual(["Pauschale", "Pauschale"]);
  });
  it("sichert alles und stellt es wieder her", () => {
    const kunden = speichereKunde([], { ...leererEntwurf().kunde, name: "Kunde" });
    const rechnungen = verzeichne([], [beispiel as Rechnung], "2026-12-16");
    speichere("stammdaten", { ...leereStammdaten(), name: "Ich" });
    speichere("kunden", kunden);
    speichere("rechnungen", rechnungen);
    const text = erstelleSicherung("2026-12-17");
    ablage.clear();
    const { erstelltAm, daten } = liesSicherung(text);
    expect(erstelltAm).toBe("2026-12-17");
    expect(stelleWiederHer(daten)).toBe(true);
    expect(lade("stammdaten").name).toBe("Ich");
    expect(lade("kunden")).toEqual(kunden);
    expect(lade("rechnungen")).toEqual(rechnungen);
  });
  it("lehnt fremde und neuere Dateien ab und verwirft Unsinn", () => {
    expect(() => liesSicherung("{kaputt")).toThrow("keine Sicherung");
    expect(() => liesSicherung("[]")).toThrow("keine Sicherung");
    expect(() => liesSicherung('{"format":"ausgangsrechnung-sicherung","version":2}')).toThrow("neueren Version");
    const { daten } = liesSicherung('{"format":"ausgangsrechnung-sicherung","version":1,"kunden":[null,{"name":5}],"rechnungen":[{"nummer":"1"}]}');
    expect(daten.kunden).toEqual([]);
    expect(daten.rechnungen).toEqual([]);
  });
  it("behält den alten Stand, wenn das Wiederherstellen scheitert", () => {
    speichere("stammdaten", { ...leereStammdaten(), name: "Alt" });
    const { daten } = liesSicherung('{"format":"ausgangsrechnung-sicherung","version":1,"stammdaten":{"name":"Neu"},"kunden":[{"name":"K"}]}');
    let voll = true;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => ablage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (voll && k.endsWith("kunden")) { voll = false; throw new Error("voll"); }
        ablage.set(k, v);
      },
    });
    expect(stelleWiederHer(daten)).toBe(false);
    expect(lade("stammdaten").name).toBe("Alt");
  });
});

describe("Storno und Korrektur", () => {
  it("bereitet die korrigierte Rechnung vollständig vor", () => {
    const r = beispiel as Rechnung;
    const e = korrekturEntwurf(r, "2026-003", "2026-12-20");
    const neu = zuRechnung(e, leereStammdaten());
    expect(neu).toMatchObject({ nummer: "2026-003", datum: "2026-12-20", faelligAm: "2027-01-03", kunde: r.kunde, rahmen: r.rahmen, leistungVon: r.leistungVon });
    expect(neu.positionen).toEqual(r.positionen);
    expect(neu.bezug).toEqual({ art: "korrektur", nummer: r.nummer, datum: r.datum });
  });
  it("erkennt Folgebelege und verwirft beschädigte Inhalte", () => {
    const r = beispiel as Rechnung;
    const liste = verzeichne([], [r, storniere(r, { nummer: "2026-002", datum: "2026-12-20" })], "2026-12-20");
    expect(findeFolge(liste, "2026-001", "storno")?.nummer).toBe("2026-002");
    expect(findeFolge(liste, "2026-001", "korrektur")).toBeUndefined();
    const sicherung = { format: "ausgangsrechnung-sicherung", version: 1, rechnungen: [...liste, { ...liste[0], nummer: "x", rechnung: { nummer: 5 } }] };
    const { rechnungen } = liesSicherung(JSON.stringify(sicherung)).daten;
    expect(rechnungen.slice(0, 2)).toEqual(liste);
    expect(rechnungen[2]).not.toHaveProperty("rechnung");
  });
});

describe("Kundenliste", () => {
  const k = { ...leererEntwurf().kunde, name: "Muster GmbH", ort: "A" };
  it("legt an, aktualisiert und sortiert", () => {
    let liste = speichereKunde(speichereKunde([], k), { ...k, name: "Ärzte", ort: "B" });
    expect(liste.map((x) => x.name)).toEqual(["Ärzte", "Muster GmbH"]);
    liste = speichereKunde(liste, { ...k, name: "muster gmbh ", ort: "C" });
    expect(liste).toHaveLength(2);
    expect(findeKunde(liste, k)!.ort).toBe("C");
    expect(istUnveraendert(findeKunde(liste, k)!, k)).toBe(false);
  });
  it("hält gleichnamige Kunden mit eigener Kundennummer auseinander", () => {
    const liste = speichereKunde(speichereKunde([], { ...k, kundennummer: "1" }), { ...k, kundennummer: "2", ort: "B" });
    expect(liste).toHaveLength(2);
    expect(findeKunde(liste, { ...k, kundennummer: "2" })!.ort).toBe("B");
  });
});

describe("Rechnungsnummern", () => {
  const liste = (...nummern: string[]): Eintrag[] => nummern.map((nummer) => ({ nummer, datum: "2026-01-01", kunde: "K", betragCent: 1, erzeugtAm: "2026-01-01" }));
  it.each([
    [[], "2026-12-16", "2026-001"],
    [["2026-001", "2026-009"], "2026-12-16", "2026-010"],
    [["2026-010", "2026-002"], "2026-12-16", "2026-011"],
    [["2026-017"], "2027-01-05", "2027-001"],
    [["2026-017", "2027-001", "2026-018"], "2027-01-05", "2027-002"],
    [["RE-2026/09"], "2026-12-16", "RE-2026/10"],
    [["2026014"], "2026-12-16", "2026015"],
    [["2026014"], "2027-12-16", "2027001"],
    [["99"], "2026-12-16", "100"],
    [["Sonder"], "2026-12-16", ""],
    [["2027-001"], "2026-12-16", "2027-002"],
  ])("%j am %s: %s", (nummern, datum, erwartet) => expect(naechsteNummer(liste(...nummern), datum)).toBe(erwartet));

  it("meldet nur abweichende Rechnungen zur selben Nummer", () => {
    const r = beispiel as Rechnung;
    const verzeichnis = verzeichne([], [r], "2026-12-16");
    expect(findeKonflikt(verzeichnis, r)).toBeUndefined();
    expect(findeKonflikt(verzeichnis, { ...r, nummer: "2026-002" })).toBeUndefined();
    expect(findeKonflikt(verzeichnis, { ...r, kunde: { ...r.kunde, name: "Andere" } })?.nummer).toBe("2026-001");
    expect(verzeichne(verzeichnis, [r], "2026-12-17").map((e) => e.erzeugtAm)).toEqual(["2026-12-17"]);
  });
});
