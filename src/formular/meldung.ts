import type { Fehler } from "../kern/pruefung.ts";

/** Meldung zu einem Feld. Direkt am Feld ist klar, wen sie betrifft, deshalb ohne „Verkäufer:“ usw. */
export const kurzeMeldung = (fehler: Fehler[], feld: string): string | undefined =>
  fehler.find((f) => f.feld === feld)?.meldung.replace(/^(Verkäufer|Kunde|Position \d+): /, "");
