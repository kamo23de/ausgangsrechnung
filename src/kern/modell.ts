/** Datumsangaben sind durchgängig ISO-Strings (JJJJ-MM-TT), Geldbeträge ganze Cent. */
export type IsoDatum = string;

export interface Anschrift {
  strasse: string;
  plz: string;
  ort: string;
  /** ISO-3166-Ländercode, z. B. "DE" */
  land: string;
}

export interface Verkaeufer extends Anschrift {
  name: string;
  /** Mindestens eines von Steuernummer und USt-IdNr. ist Pflicht. */
  steuernummer?: string;
  ustIdNr?: string;
  ansprechpartner?: string;
  email?: string;
  telefon?: string;
  webseite?: string;
  iban: string;
  bic?: string;
  bank?: string;
}

export interface Kunde extends Anschrift {
  name: string;
  ansprechpartner?: string;
  kundennummer?: string;
  ustIdNr?: string;
  email?: string;
  /** Leitweg-ID oder andere Käuferreferenz (BT-10). Ist sie gesetzt, entsteht eine XRechnung. */
  leitwegId?: string;
  /** Nummer, unter der dieser Kunde den Verkäufer führt (BT-29) */
  lieferantennummer?: string;
}

/** Rahmendaten zum Auftrag, z. B. einem Workshop. */
export interface Rahmendaten {
  titel?: string;
  ort?: string;
  angebotsnummer?: string;
  /** Bestellnummer des Kunden (BT-13) */
  bestellnummer?: string;
  freitext?: string;
}

export const EINHEITEN = {
  Stück: "C62",
  Pauschale: "LS",
  Stunde: "HUR",
  Tag: "DAY",
  Monat: "MON",
  Kilometer: "KMT",
} as const;
export type Einheit = keyof typeof EINHEITEN;

export interface Position {
  bezeichnung: string;
  beschreibung?: string;
  /** Höchstens drei Nachkommastellen; in einer Stornorechnung negativ */
  menge: number;
  einheit: Einheit;
  einzelpreisCent: number;
}

/** Verweis auf eine frühere Rechnung (BG-3) */
export interface Bezug {
  /** storno: hebt die Rechnung auf. korrektur: neue Rechnung anstelle der stornierten. */
  art: "storno" | "korrektur";
  nummer: string;
  datum: IsoDatum;
}

export interface Rechnung {
  nummer: string;
  datum: IsoDatum;
  leistungVon: IsoDatum;
  /** Nur bei mehrtägigen Leistungen */
  leistungBis?: IsoDatum;
  faelligAm: IsoDatum;
  verkaeufer: Verkaeufer;
  kunde: Kunde;
  rahmen?: Rahmendaten;
  positionen: Position[];
  bezug?: Bezug;
}

export const istStorno = (r: Rechnung): boolean => r.bezug?.art === "storno";

/** Erzeugt die Stornorechnung, die eine Rechnung vollständig aufhebt: gleiche Positionen, negative Mengen. */
export function storniere(original: Rechnung, angaben: { nummer: string; datum: IsoDatum; grund?: string }): Rechnung {
  const { freitext: _, ...rahmen } = original.rahmen ?? {};
  const grund = angaben.grund?.trim();
  return {
    ...original,
    nummer: angaben.nummer.trim(),
    datum: angaben.datum,
    faelligAm: angaben.datum,
    rahmen: grund ? { ...rahmen, freitext: `Grund: ${grund}` } : rahmen,
    positionen: original.positionen.map((p) => ({ ...p, menge: -p.menge })),
    bezug: { art: "storno", nummer: original.nummer, datum: original.datum },
  };
}

/** Behörden erhalten eine XRechnung (reines XML), alle anderen eine ZUGFeRD-PDF. */
export const istXRechnung = (r: Rechnung): boolean => Boolean(r.kunde.leitwegId?.trim());

export const HINWEIS_KLEINUNTERNEHMER =
  "Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG – es wird keine Umsatzsteuer berechnet.";
