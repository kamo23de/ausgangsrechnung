import { istStorno, istXRechnung, type Rechnung } from "./modell.ts";
import { pruefeRechnung, RechnungUngueltig } from "./pruefung.ts";
import { erzeugeXml } from "./xml.ts";
import { zeichneRechnung, type Schriften } from "./layout.ts";
import { macheZuZugferd } from "./pdfa.ts";

export * from "./modell.ts";
export * from "./berechnung.ts";
export { istLeitwegId, pruefeRechnung, RechnungUngueltig, type Fehler } from "./pruefung.ts";
export { erzeugeXml } from "./xml.ts";
export { ZeichenFehlt, type Schriften } from "./layout.ts";

export interface Ausgabe {
  name: string;
  inhalt: Uint8Array;
  typ: "application/pdf" | "application/xml";
}

const pruefe = (r: Rechnung) => {
  const fehler = pruefeRechnung(r);
  if (fehler.length) throw new RechnungUngueltig(fehler);
};

/** Erzeugt die Rechnung: ZUGFeRD (PDF/A-3b mit eingebettetem XML) oder für Behörden eine XRechnung (reines XML). */
export async function erzeugeRechnung(r: Rechnung, schriften: Schriften, zeitpunkt = new Date()): Promise<Ausgabe> {
  pruefe(r);
  const name = dateiname(r);
  if (istXRechnung(r)) return { name, inhalt: new TextEncoder().encode(erzeugeXml(r)), typ: "application/xml" };
  const pdf = await zeichneRechnung(r, schriften);
  const inhalt = await macheZuZugferd(pdf, erzeugeXml(r), { titel: `${istStorno(r) ? "Stornorechnung" : "Rechnung"} ${r.nummer}`, autor: r.verkaeufer.name, zeitpunkt });
  return { name, inhalt, typ: "application/pdf" };
}

/** Lesbare PDF-Ansicht ohne eingebettete Daten, zur Kontrolle einer XRechnung. */
export async function erzeugeAnsicht(r: Rechnung, schriften: Schriften): Promise<Uint8Array> {
  pruefe(r);
  return (await zeichneRechnung(r, schriften)).save();
}

export function dateiname(r: Rechnung): string {
  const nummer = r.nummer.trim().replace(/[^\p{L}\p{N}._-]+/gu, "-");
  return istXRechnung(r) ? `XRechnung_${nummer}.xml` : `${istStorno(r) ? "Stornorechnung" : "Rechnung"}_${nummer}.pdf`;
}
