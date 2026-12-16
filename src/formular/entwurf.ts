import type { Einheit, Rechnung } from "../kern/modell.ts";
import { istDatum } from "../kern/pruefung.ts";

/** Formularstand: alles so, wie es eingetippt wurde. Erst zuRechnung() deutet die Werte. */
export interface Stammdaten {
  name: string; strasse: string; plz: string; ort: string; land: string;
  steuernummer: string; ustIdNr: string;
  ansprechpartner: string; email: string; telefon: string; webseite: string;
  iban: string; bic: string; bank: string;
  zahlungszielTage: string;
}

export interface KundeEntwurf {
  name: string; ansprechpartner: string; strasse: string; plz: string; ort: string; land: string;
  kundennummer: string; ustIdNr: string; email: string; leitwegId: string; lieferantennummer: string;
}

export interface RahmenEntwurf {
  titel: string; ort: string; angebotsnummer: string; bestellnummer: string; freitext: string;
}

export interface PositionEntwurf {
  id: string; bezeichnung: string; beschreibung: string; menge: string; einheit: Einheit; preis: string;
}

export interface Entwurf {
  nummer: string;
  datum: string;
  leistungVon: string;
  leistungBis: string;
  /** Leer bedeutet: Rechnungsdatum plus Zahlungsziel */
  faelligAm: string;
  kunde: KundeEntwurf;
  rahmen: RahmenEntwurf;
  positionen: PositionEntwurf[];
  /** Nur bei korrigierten Rechnungen: die stornierte Rechnung, an deren Stelle diese tritt */
  ersetztNummer: string;
  ersetztDatum: string;
}

export const leereStammdaten = (): Stammdaten => ({
  name: "", strasse: "", plz: "", ort: "", land: "DE", steuernummer: "", ustIdNr: "",
  ansprechpartner: "", email: "", telefon: "", webseite: "", iban: "", bic: "", bank: "", zahlungszielTage: "14",
});

export const leerePosition = (): PositionEntwurf => ({
  id: crypto.randomUUID(), bezeichnung: "", beschreibung: "", menge: "1", einheit: "Pauschale", preis: "",
});

export const leererEntwurf = (heute = heutigesDatum()): Entwurf => ({
  nummer: "", datum: heute, leistungVon: "", leistungBis: "", faelligAm: "",
  kunde: { name: "", ansprechpartner: "", strasse: "", plz: "", ort: "", land: "DE", kundennummer: "", ustIdNr: "", email: "", leitwegId: "", lieferantennummer: "" },
  rahmen: { titel: "", ort: "", angebotsnummer: "", bestellnummer: "", freitext: "" },
  positionen: [leerePosition()],
  ersetztNummer: "", ersetztDatum: "",
});

/** Heutiges Datum in Ortszeit (toISOString wäre UTC und nachts einen Tag zu früh) */
export function heutigesDatum(jetzt = new Date()): string {
  const zwei = (n: number) => String(n).padStart(2, "0");
  return `${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}`;
}

/**
 * Liest eine Zahl in deutscher Schreibweise: "1.234,56", "85", "3,5", "85 €".
 * Ein Punkt gilt nur dann als Dezimalpunkt, wenn er kein Tausenderpunkt sein kann ("12.50").
 * Nicht lesbare Eingaben ergeben NaN.
 */
export function leseZahl(eingabe: string): number {
  const s = eingabe.replace(/[\s€]/g, "");
  if (/^\d+(,\d+)?$/.test(s) || /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replaceAll(".", "").replace(",", "."));
  if (/^\d+\.\d+$/.test(s)) return Number(s);
  return NaN;
}

/** Betrag in Cent; mehr als zwei Nachkommastellen ergeben NaN statt stiller Rundung. */
export function leseCent(eingabe: string): number {
  const cent = leseZahl(eingabe) * 100;
  return Math.abs(cent - Math.round(cent)) < 1e-6 ? Math.round(cent) : NaN;
}

export function faelligkeit(e: Entwurf, s: Stammdaten): string {
  if (e.faelligAm) return e.faelligAm;
  const tage = leseZahl(s.zahlungszielTage);
  if (!istDatum(e.datum) || !Number.isInteger(tage) || tage > 3650) return "";
  const d = new Date(`${e.datum}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/** Entfernt Leerraum am Rand und lässt leere Felder weg. */
function gefuellt<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v !== ""),
  ) as Partial<T>;
}

/** Ergebnis kann unvollständig sein und muss durch pruefeRechnung(). */
export function zuRechnung(e: Entwurf, s: Stammdaten): Rechnung {
  const { zahlungszielTage: _, ...verkaeufer } = s;
  const pflicht = { name: "", strasse: "", plz: "", ort: "", land: "" };
  return {
    nummer: e.nummer.trim(),
    datum: e.datum,
    leistungVon: e.leistungVon,
    ...(e.leistungBis ? { leistungBis: e.leistungBis } : {}),
    faelligAm: faelligkeit(e, s),
    verkaeufer: { ...pflicht, iban: "", ...gefuellt(verkaeufer) },
    kunde: { ...pflicht, ...gefuellt(e.kunde) },
    rahmen: gefuellt(e.rahmen),
    ...(e.ersetztNummer ? { bezug: { art: "korrektur" as const, nummer: e.ersetztNummer.trim(), datum: e.ersetztDatum } } : {}),
    positionen: e.positionen.map((p) => ({
      bezeichnung: p.bezeichnung.trim(),
      ...(p.beschreibung.trim() ? { beschreibung: p.beschreibung.trim() } : {}),
      menge: leseZahl(p.menge),
      einheit: p.einheit,
      einzelpreisCent: leseCent(p.preis),
    })),
  };
}

/** Entwurf für die korrigierte Fassung einer stornierten Rechnung: alles übernommen, aber neue Nummer und neues Datum. */
export function korrekturEntwurf(r: Omit<Rechnung, "verkaeufer">, nummer: string, heute = heutigesDatum()): Entwurf {
  const leer = leererEntwurf(heute);
  return {
    ...leer,
    nummer,
    leistungVon: r.leistungVon,
    leistungBis: r.leistungBis ?? "",
    kunde: { ...leer.kunde, ...r.kunde },
    rahmen: { ...leer.rahmen, ...r.rahmen },
    positionen: r.positionen.map((p) => ({
      ...leerePosition(),
      bezeichnung: p.bezeichnung,
      beschreibung: p.beschreibung ?? "",
      menge: String(p.menge).replace(".", ","),
      einheit: p.einheit,
      preis: (p.einzelpreisCent / 100).toFixed(2).replace(".", ","),
    })),
    ersetztNummer: r.nummer,
    ersetztDatum: r.datum,
  };
}
