import type { Rechnung } from "./modell.ts";
import { pruefeRechnung, RechnungUngueltig } from "./pruefung.ts";
import { erzeugeXml } from "./xml.ts";
import { zeichneRechnung, type Schriften } from "./layout.ts";
import { macheZuZugferd } from "./pdfa.ts";

export * from "./modell.ts";
export * from "./berechnung.ts";
export { pruefeRechnung, RechnungUngueltig, type Fehler } from "./pruefung.ts";
export { erzeugeXml } from "./xml.ts";
export { ZeichenFehlt, type Schriften } from "./layout.ts";

/** Erzeugt aus einer Rechnung eine ZUGFeRD-Datei (PDF/A-3b mit eingebettetem EN-16931-XML). */
export async function erzeugeRechnung(r: Rechnung, schriften: Schriften, zeitpunkt = new Date()): Promise<Uint8Array> {
  const fehler = pruefeRechnung(r);
  if (fehler.length) throw new RechnungUngueltig(fehler);
  const pdf = await zeichneRechnung(r, schriften);
  return macheZuZugferd(pdf, erzeugeXml(r), { titel: `Rechnung ${r.nummer}`, autor: r.verkaeufer.name, zeitpunkt });
}

export function dateiname(r: Rechnung): string {
  return `Rechnung_${r.nummer.trim().replace(/[^\p{L}\p{N}._-]+/gu, "-")}.pdf`;
}
