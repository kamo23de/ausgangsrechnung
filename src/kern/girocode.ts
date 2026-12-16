import { encode } from "uqr";
import type { Rechnung } from "./modell.ts";
import { centAlsDezimal, gesamtbetrag } from "./berechnung.ts";

const einzeilig = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Inhalt des GiroCodes nach EPC069-12 (Version 002, UTF-8, SEPA-Überweisung).
 * Liefert undefined, wenn nichts zu zahlen ist oder der Betrag außerhalb des Standards liegt.
 */
export function girocodeInhalt(r: Rechnung): string | undefined {
  const cent = gesamtbetrag(r);
  if (cent < 1 || cent > 99_999_999_999) return undefined;
  const ohneLeer = (s = "") => s.replace(/\s/g, "").toUpperCase();
  const inhalt = [
    "BCD", "002", "1", "SCT",
    ohneLeer(r.verkaeufer.bic),
    einzeilig(r.verkaeufer.name, 70),
    ohneLeer(r.verkaeufer.iban),
    `EUR${centAlsDezimal(cent)}`,
    "", // Zweckcode
    "", // strukturierte Referenz
    einzeilig(r.nummer, 140),
  ].join("\n");
  // Mehr als 331 Byte lässt der Standard nicht zu
  return new TextEncoder().encode(inhalt).length <= 331 ? inhalt : undefined;
}

/** QR-Code als Punktraster ohne Rand; Fehlerkorrektur M und höchstens Version 13 wie im Standard verlangt. */
export function girocodeRaster(inhalt: string): boolean[][] {
  return encode([...new TextEncoder().encode(inhalt)], { ecc: "M", boostEcc: false, maxVersion: 13, border: 0 }).data;
}
