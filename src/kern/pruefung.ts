import { EINHEITEN, istStorno, istXRechnung, type Rechnung } from "./modell.ts";
import { gesamtbetrag } from "./berechnung.ts";

export interface Fehler {
  /** Pfad zum Feld, z. B. "positionen[0].menge" */
  feld: string;
  meldung: string;
}

export function istDatum(wert: unknown): boolean {
  if (typeof wert !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(wert)) return false;
  const d = new Date(`${wert}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(wert);
}

export function istIban(wert: string): boolean {
  const iban = wert.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  if (iban.startsWith("DE") && iban.length !== 22) return false;
  const ziffern = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (b) => String(b.charCodeAt(0) - 55));
  return BigInt(ziffern) % 97n === 1n;
}

/**
 * Prüft Aufbau und Prüfziffer (ISO 7064, Modulo 97-10) einer Leitweg-ID.
 * undefined heißt: kein Aufbau einer Leitweg-ID, also vermutlich eine andere Käuferreferenz.
 */
export function istLeitwegId(wert: string): boolean | undefined {
  const id = wert.trim().toUpperCase();
  if (!/^\d{2,12}(-[A-Z0-9]{1,30})?-\d{2}$/.test(id)) return undefined;
  return BigInt(id.replaceAll("-", "").replace(/[A-Z]/g, (b) => String(b.charCodeAt(0) - 55))) % 97n === 1n;
}

const istEmail = (wert: string) => /^[^@\s.][^@\s]*[^@\s.]@[^@\s.][^@\s]*[^@\s.]$/.test(wert.trim());

/** Prüft eine Rechnung fachlich. Eine leere Liste heißt: kann erzeugt werden. */
export function pruefeRechnung(r: Rechnung): Fehler[] {
  const fehler: Fehler[] = [];
  const melde = (feld: string, meldung: string) => fehler.push({ feld, meldung });
  const pflicht = (feld: string, wert: string | undefined, name: string) => {
    if (!wert?.trim()) melde(feld, `${name} fehlt.`);
  };

  pflicht("nummer", r.nummer, "Rechnungsnummer");
  for (const [feld, name] of [
    ["datum", "Rechnungsdatum"],
    ["leistungVon", "Leistungsdatum"],
    ["faelligAm", "Fälligkeitsdatum"],
  ] as const) {
    if (!istDatum(r[feld])) melde(feld, `${name} fehlt oder ist ungültig.`);
  }
  if (r.leistungBis !== undefined) {
    if (!istDatum(r.leistungBis)) melde("leistungBis", "Ende der Leistung ist ungültig.");
    else if (r.leistungBis < r.leistungVon) melde("leistungBis", "Ende der Leistung liegt vor dem Beginn.");
  }
  if (istDatum(r.faelligAm) && istDatum(r.datum) && r.faelligAm < r.datum)
    melde("faelligAm", "Fälligkeit liegt vor dem Rechnungsdatum.");

  if (r.bezug) {
    const { nummer, datum } = r.bezug;
    pflicht("bezug.nummer", nummer, "Nummer der ursprünglichen Rechnung");
    if (nummer.trim().toLowerCase() === r.nummer.trim().toLowerCase()) melde("nummer", "Storno und Korrektur brauchen eine eigene Rechnungsnummer.");
    if (!istDatum(datum)) melde("bezug.datum", "Datum der ursprünglichen Rechnung fehlt oder ist ungültig.");
    else if (istDatum(r.datum) && r.datum < datum) melde("datum", "Rechnungsdatum liegt vor dem Datum der ursprünglichen Rechnung.");
  }

  for (const [rolle, name] of [["verkaeufer", "Verkäufer"], ["kunde", "Kunde"]] as const) {
    const p = r[rolle];
    pflicht(`${rolle}.name`, p.name, `${name}: Name`);
    pflicht(`${rolle}.strasse`, p.strasse, `${name}: Straße`);
    pflicht(`${rolle}.plz`, p.plz, `${name}: PLZ`);
    pflicht(`${rolle}.ort`, p.ort, `${name}: Ort`);
    if (!/^[A-Z]{2}$/.test(p.land)) melde(`${rolle}.land`, `${name}: Land muss ein zweistelliger Code sein, z. B. DE.`);
    if (p.ustIdNr && !/^[A-Z]{2}[A-Z0-9+*]{2,13}$/.test(p.ustIdNr.replace(/\s/g, "")))
      melde(`${rolle}.ustIdNr`, `${name}: USt-IdNr. muss mit dem Ländercode beginnen, z. B. DE123456789.`);
  }
  if (!r.verkaeufer.steuernummer?.trim() && !r.verkaeufer.ustIdNr?.trim())
    melde("verkaeufer.steuernummer", "Steuernummer oder USt-IdNr. ist Pflicht.");
  if (!istIban(r.verkaeufer.iban)) melde("verkaeufer.iban", r.verkaeufer.iban ? "IBAN ist ungültig." : "IBAN fehlt.");

  if (istXRechnung(r)) {
    const { verkaeufer: v, kunde: k } = r;
    const leitweg = istLeitwegId(k.leitwegId!);
    if (leitweg === false) melde("kunde.leitwegId", "Kunde: Die Prüfziffer der Leitweg-ID stimmt nicht. Bitte auf Tippfehler prüfen.");
    if (k.email ? !istEmail(k.email) : !leitweg)
      melde("kunde.email", k.email ? "Kunde: E-Mail ist ungültig." : "Kunde: Ohne Leitweg-ID verlangt die XRechnung eine E-Mail-Adresse.");
    pflicht("verkaeufer.ansprechpartner", v.ansprechpartner, "Für XRechnung nötig: Ansprechperson");
    if ((v.telefon?.match(/\d/g)?.length ?? 0) < 3) melde("verkaeufer.telefon", "Für XRechnung nötig: Telefonnummer fehlt oder ist ungültig.");
    if (!istEmail(v.email ?? "")) melde("verkaeufer.email", "Für XRechnung nötig: E-Mail fehlt oder ist ungültig.");
  }

  if (r.positionen.length === 0) melde("positionen", "Mindestens eine Position ist nötig.");
  r.positionen.forEach((p, i) => {
    const feld = `positionen[${i}]`;
    const name = `Position ${i + 1}`;
    pflicht(`${feld}.bezeichnung`, p.bezeichnung, `${name}: Bezeichnung`);
    const menge = istStorno(r) ? -p.menge : p.menge;
    if (!(menge > 0) || !Number.isFinite(menge))
      melde(`${feld}.menge`, `${name}: Menge muss ${istStorno(r) ? "in einer Stornorechnung kleiner" : "größer"} als 0 sein.`);
    else if (Math.abs(p.menge * 1000 - Math.round(p.menge * 1000)) > 1e-6)
      melde(`${feld}.menge`, `${name}: Menge darf höchstens drei Nachkommastellen haben.`);
    if (!Number.isSafeInteger(p.einzelpreisCent) || p.einzelpreisCent < 0)
      melde(`${feld}.einzelpreisCent`, `${name}: Einzelpreis fehlt oder ist ungültig (höchstens zwei Nachkommastellen).`);
    if (!Object.hasOwn(EINHEITEN, p.einheit)) melde(`${feld}.einheit`, p.einheit ? `${name}: Einheit „${p.einheit}“ ist unbekannt.` : `${name}: Einheit fehlt.`);
  });
  if (fehler.length === 0 && !Number.isSafeInteger(gesamtbetrag(r))) melde("positionen", "Gesamtbetrag ist zu groß.");

  return fehler;
}

export class RechnungUngueltig extends Error {
  readonly fehler: Fehler[];
  constructor(fehler: Fehler[]) {
    super(fehler.map((f) => f.meldung).join("\n"));
    this.name = "RechnungUngueltig";
    this.fehler = fehler;
  }
}
