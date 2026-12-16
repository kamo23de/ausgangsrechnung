import type { Bezug, Einheit, Position, Rechnung } from "./modell.ts";

/** Positionsbetrag in Cent, kaufmännisch gerundet (vom Nullpunkt weg, damit ein Storno genau aufhebt). Rechnet ganzzahlig, um Gleitkommafehler zu vermeiden. */
export function positionsbetrag(p: Position): number {
  const tausendstel = BigInt(Math.round(Math.abs(p.menge) * 1000)) * BigInt(p.einzelpreisCent);
  const betrag = Number((tausendstel + 500n) / 1000n);
  return p.menge < 0 && betrag ? -betrag : betrag;
}

export function gesamtbetrag(r: Rechnung): number {
  return r.positionen.reduce((summe, p) => summe + positionsbetrag(p), 0);
}

/** 12345 -> "123.45" (für XML) */
export function centAlsDezimal(cent: number): string {
  const betrag = Math.abs(cent);
  return `${cent < 0 ? "-" : ""}${Math.trunc(betrag / 100)}.${String(betrag % 100).padStart(2, "0")}`;
}

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export const formatEuro = (cent: number): string => euro.format(cent / 100);

const zahl = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 3 });
const MEHRZAHL: Partial<Record<Einheit, string>> = { Pauschale: "Pauschalen", Stunde: "Stunden", Tag: "Tage", Monat: "Monate" };
export const formatMenge = ({ menge, einheit }: Position): string =>
  `${zahl.format(menge)} ${Math.abs(menge) === 1 ? einheit : (MEHRZAHL[einheit] ?? einheit)}`;

/** "2026-03-01" -> "01.03.2026" */
export const formatDatum = (d: string): string => d.split("-").reverse().join(".");

export function formatLeistung(r: Rechnung): string {
  return r.leistungBis && r.leistungBis !== r.leistungVon
    ? `${formatDatum(r.leistungVon)} – ${formatDatum(r.leistungBis)}`
    : formatDatum(r.leistungVon);
}

export const formatBezug = ({ art, nummer, datum }: Bezug): string =>
  art === "storno"
    ? `Diese Stornorechnung hebt die Rechnung ${nummer} vom ${formatDatum(datum)} vollständig auf.`
    : `Diese Rechnung ersetzt die stornierte Rechnung ${nummer} vom ${formatDatum(datum)}.`;
