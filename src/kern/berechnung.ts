import type { Einheit, Position, Rechnung } from "./modell.ts";

/** Positionsbetrag in Cent, kaufmännisch gerundet. Rechnet ganzzahlig, um Gleitkommafehler zu vermeiden. */
export function positionsbetrag(p: Position): number {
  const tausendstel = BigInt(Math.round(p.menge * 1000)) * BigInt(p.einzelpreisCent);
  return Number((tausendstel + 500n) / 1000n);
}

export function gesamtbetrag(r: Rechnung): number {
  return r.positionen.reduce((summe, p) => summe + positionsbetrag(p), 0);
}

/** 12345 -> "123.45" (für XML) */
export function centAlsDezimal(cent: number): string {
  return `${Math.trunc(cent / 100)}.${String(cent % 100).padStart(2, "0")}`;
}

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export const formatEuro = (cent: number): string => euro.format(cent / 100);

const zahl = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 3 });
const MEHRZAHL: Partial<Record<Einheit, string>> = { Pauschale: "Pauschalen", Stunde: "Stunden", Tag: "Tage", Monat: "Monate" };
export const formatMenge = ({ menge, einheit }: Position): string =>
  `${zahl.format(menge)} ${menge === 1 ? einheit : (MEHRZAHL[einheit] ?? einheit)}`;

/** "2026-03-01" -> "01.03.2026" */
export const formatDatum = (d: string): string => d.split("-").reverse().join(".");

export function formatLeistung(r: Rechnung): string {
  return r.leistungBis && r.leistungBis !== r.leistungVon
    ? `${formatDatum(r.leistungVon)} – ${formatDatum(r.leistungBis)}`
    : formatDatum(r.leistungVon);
}
