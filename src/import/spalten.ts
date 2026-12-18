/**
 * Spalten der Excel-Vorlage. Vorlagenskript und Import nutzen beide diese Liste.
 * Beim Einlesen zählt nur die Überschrift, nicht die Reihenfolge.
 */
export interface Spalte {
  titel: string;
  pflicht?: boolean;
  art: "text" | "datum" | "zahl" | "geld" | "einheit" | "land" | "formel";
  breite: number;
  beispiel: string | number;
}

export const BLATT_KUNDEN = "Kunden";
export const BLATT_RECHNUNGEN = "Rechnungen";
export const BLATT_POSITIONEN = "Positionen";

/** Zeilen mit dieser Nummer in der ersten Spalte zeigen nur das Format und werden nicht eingelesen. */
export const BEISPIEL_NUMMER = "BEISPIEL";

// Die erste Spalte jedes Blatts ist sein Schlüssel.
export const SPALTEN_KUNDEN = {
  kundennummer: { titel: "Kundennummer", pflicht: true, art: "text", breite: 17, beispiel: BEISPIEL_NUMMER },
  name: { titel: "Name", pflicht: true, art: "text", breite: 30, beispiel: "Stadt Beispielstadt" },
  ansprechpartner: { titel: "Ansprechperson", art: "text", breite: 20, beispiel: "Kim Muster" },
  strasse: { titel: "Straße", pflicht: true, art: "text", breite: 24, beispiel: "Beispielstraße 25" },
  plz: { titel: "PLZ", pflicht: true, art: "text", breite: 9, beispiel: "01234" },
  ort: { titel: "Ort", pflicht: true, art: "text", breite: 18, beispiel: "Beispielstadt" },
  land: { titel: "Land", art: "land", breite: 14, beispiel: "Deutschland" },
  email: { titel: "E-Mail", art: "text", breite: 26, beispiel: "rechnung@example.org" },
  ustIdNr: { titel: "USt-IdNr.", art: "text", breite: 15, beispiel: "" },
  leitwegId: { titel: "Leitweg-ID", art: "text", breite: 26, beispiel: "04011000-1234512345-06" },
  lieferantennummer: { titel: "Lieferantennummer", art: "text", breite: 19, beispiel: "" },
} as const satisfies Record<string, Spalte>;

export const SPALTEN_RECHNUNGEN = {
  nummer: { titel: "Rechnungsnummer", pflicht: true, art: "text", breite: 18, beispiel: BEISPIEL_NUMMER },
  datum: { titel: "Rechnungsdatum", pflicht: true, art: "datum", breite: 17, beispiel: "2026-03-16" },
  leistungVon: { titel: "Leistungsdatum", pflicht: true, art: "datum", breite: 17, beispiel: "2026-03-10" },
  leistungBis: { titel: "Leistungsende", art: "datum", breite: 15, beispiel: "2026-03-11" },
  faelligAm: { titel: "Fällig am", art: "datum", breite: 12, beispiel: "2026-03-30" },
  kundennummer: { titel: "Kundennummer", pflicht: true, art: "text", breite: 17, beispiel: BEISPIEL_NUMMER },
  kundeName: { titel: "Kunde", art: "formel", breite: 28, beispiel: "" },
  titel: { titel: "Titel", art: "text", breite: 34, beispiel: "Workshop „Moderation“" },
  leistungsort: { titel: "Leistungsort", art: "text", breite: 22, beispiel: "Beispielstadt" },
  angebotsnummer: { titel: "Angebotsnummer", art: "text", breite: 17, beispiel: "A-2026-014" },
  bestellnummer: { titel: "Bestellnummer", art: "text", breite: 16, beispiel: "" },
  freitext: { titel: "Freitext", art: "text", breite: 36, beispiel: "Vielen Dank für den Auftrag." },
  stornoZu: { titel: "Storno zu", art: "text", breite: 18, beispiel: "" },
  ersetzt: { titel: "Ersetzt Rechnung", art: "text", breite: 18, beispiel: "" },
  summe: { titel: "Summe", art: "formel", breite: 13, beispiel: "" },
} as const satisfies Record<string, Spalte>;

export const SPALTEN_POSITIONEN = {
  nummer: { titel: "Rechnungsnummer", pflicht: true, art: "text", breite: 18, beispiel: BEISPIEL_NUMMER },
  bezeichnung: { titel: "Bezeichnung", pflicht: true, art: "text", breite: 36, beispiel: "Durchführung Workshop" },
  beschreibung: { titel: "Beschreibung", art: "text", breite: 40, beispiel: "Zwei Tage vor Ort" },
  menge: { titel: "Menge", pflicht: true, art: "zahl", breite: 10, beispiel: 2 },
  einheit: { titel: "Einheit", pflicht: true, art: "einheit", breite: 13, beispiel: "Tag" },
  preis: { titel: "Einzelpreis", pflicht: true, art: "geld", breite: 14, beispiel: 950 },
  betrag: { titel: "Betrag", art: "formel", breite: 13, beispiel: "" },
} as const satisfies Record<string, Spalte>;

export const BLATT_ICH = "Ich";

export interface Angabe {
  titel: string;
  /** Weitere Bezeichnungen, unter denen die Angabe erkannt wird */
  auch: string[];
  hinweis: string;
}

/**
 * Eigene Daten im Blatt „Ich“, gleiche Bezeichnungen wie unter „Meine Daten“.
 * Das Blatt ist freiwillig. Erkannt werden Bezeichnung und Wert nebeneinander oder Überschriften mit Werten darunter.
 */
export const ANGABEN_ICH = {
  name: { titel: "Name oder Firma", auch: ["Name", "Firma", "Firmenname", "Mein Name"], hinweis: "Pflicht" },
  strasse: { titel: "Straße und Hausnummer", auch: ["Straße", "Strasse", "Adresse", "Anschrift"], hinweis: "Pflicht" },
  plz: { titel: "PLZ", auch: ["Postleitzahl"], hinweis: "Pflicht" },
  ort: { titel: "Ort", auch: ["Stadt", "Wohnort"], hinweis: "Pflicht" },
  land: { titel: "Land", auch: [], hinweis: "Leer heißt Deutschland" },
  steuernummer: { titel: "Steuernummer", auch: ["StNr", "Steuer-Nr"], hinweis: "Steuernummer oder USt-IdNr. ist Pflicht" },
  ustIdNr: { titel: "USt-IdNr.", auch: ["UStIdNr", "USt-ID", "Umsatzsteuer-ID", "Umsatzsteuer-Identifikationsnummer"], hinweis: "" },
  iban: { titel: "IBAN", auch: [], hinweis: "Pflicht" },
  bic: { titel: "BIC", auch: [], hinweis: "" },
  bank: { titel: "Bank", auch: ["Bankname", "Kreditinstitut"], hinweis: "" },
  zahlungszielTage: { titel: "Zahlungsziel in Tagen", auch: ["Zahlungsziel"], hinweis: "Zum Beispiel 14" },
  ansprechpartner: { titel: "Ansprechperson", auch: ["Ansprechpartner", "Ansprechpartnerin", "Kontaktperson"], hinweis: "Pflicht für XRechnung" },
  email: { titel: "E-Mail", auch: ["Mail", "Email", "E-Mail-Adresse"], hinweis: "Pflicht für XRechnung" },
  telefon: { titel: "Telefon", auch: ["Tel", "Telefonnummer", "Mobil", "Handy"], hinweis: "Pflicht für XRechnung" },
  webseite: { titel: "Webseite", auch: ["Website", "Homepage", "Internet", "Web"], hinweis: "" },
} as const satisfies Record<string, Angabe>;
