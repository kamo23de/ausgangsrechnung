import type { Bezug, Rechnung } from "../kern/modell.ts";
import { gesamtbetrag } from "../kern/berechnung.ts";

export type Rechnungsinhalt = Omit<Rechnung, "verkaeufer">;

/** Merkt sich, welche Rechnungen erzeugt wurden. Ersetzt nicht die Aufbewahrung der Dateien. */
export interface Eintrag {
  nummer: string;
  datum: string;
  kunde: string;
  betragCent: number;
  erzeugtAm: string;
  /** Inhalt für Storno und Korrektur. Fehlt bei Einträgen aus früheren Versionen. Eigene Daten kommen aus den Stammdaten. */
  rechnung?: Rechnungsinhalt;
}

const gleich = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const findeEintrag = (liste: Eintrag[], nummer: string): Eintrag | undefined =>
  nummer.trim() ? liste.find((e) => gleich(e.nummer, nummer)) : undefined;

/** Eintrag zur selben Nummer, der eine andere Rechnung beschreibt. Erneutes Erzeugen derselben Rechnung ist erlaubt. */
export function findeKonflikt(liste: Eintrag[], r: Rechnung): Eintrag | undefined {
  const e = findeEintrag(liste, r.nummer);
  return e && (e.datum !== r.datum || !gleich(e.kunde, r.kunde.name) || e.betragCent !== gesamtbetrag(r)) ? e : undefined;
}

/** Spätere Rechnung, die sich als Storno oder Korrektur auf diese Nummer bezieht. */
export const findeFolge = (liste: Eintrag[], nummer: string, art: Bezug["art"]): Eintrag | undefined =>
  liste.find((e) => e.rechnung?.bezug?.art === art && gleich(e.rechnung.bezug.nummer, nummer));

/** Trägt Rechnungen ein; vorhandene Nummern werden ersetzt. Die jüngsten stehen am Ende. */
export function verzeichne(liste: Eintrag[], rechnungen: Rechnung[], erzeugtAm: string): Eintrag[] {
  const neu = rechnungen.map((r) => {
    const { verkaeufer: _, ...rechnung } = r;
    return { nummer: r.nummer, datum: r.datum, kunde: r.kunde.name, betragCent: gesamtbetrag(r), erzeugtAm, rechnung };
  });
  return [...liste.filter((e) => !neu.some((n) => gleich(n.nummer, e.nummer))), ...neu];
}

/** Zerlegt "RE-2026-014" in Vorsatz und laufende Nummer. "2026014" gilt als Jahr plus laufende Nummer. */
function zerlege(nummer: string): { vorsatz: string; lfd: string } | undefined {
  const t = /^(.*?)(\d+)$/s.exec(nummer.trim());
  if (!t) return undefined;
  const jahrVorn = /^(20\d\d)(\d{2,})$/.exec(t[2]!);
  return jahrVorn ? { vorsatz: t[1]! + jahrVorn[1], lfd: jahrVorn[2]! } : { vorsatz: t[1]!, lfd: t[2]! };
}

/**
 * Schlägt die nächste Nummer im Muster der zuletzt erzeugten Rechnung vor.
 * Enthält das Muster ein früheres Jahr, beginnt die Zählung im neuen Jahr wieder bei 1.
 */
export function naechsteNummer(liste: Eintrag[], rechnungsdatum: string): string {
  const jahr = rechnungsdatum.slice(0, 4);
  const letzte = liste.at(-1);
  if (!letzte) return /^20\d\d$/.test(jahr) ? `${jahr}-001` : "";
  const muster = zerlege(letzte.nummer);
  if (!muster) return "";
  const vorsatz = muster.vorsatz.replace(/(?<!\d)20\d\d(?!\d)/, (alt) => (jahr > alt ? jahr : alt));
  const hoechste = liste
    .map((e) => zerlege(e.nummer))
    .filter((z) => z && gleich(z.vorsatz, vorsatz))
    .reduce((max, z) => (BigInt(z!.lfd) > max ? BigInt(z!.lfd) : max), 0n);
  return vorsatz + String(hoechste + 1n).padStart(muster.lfd.length, "0");
}
