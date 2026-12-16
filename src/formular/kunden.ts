import type { KundeEntwurf } from "./entwurf.ts";

export interface GespeicherterKunde extends KundeEntwurf {
  id: string;
}

const FELDER = ["name", "ansprechpartner", "strasse", "plz", "ort", "land", "kundennummer", "ustIdNr", "email", "leitwegId", "lieferantennummer"] as const;

export const ohneId = (k: GespeicherterKunde): KundeEntwurf =>
  Object.fromEntries(FELDER.map((f) => [f, k[f]])) as unknown as KundeEntwurf;

/** Derselbe Kunde hat dieselbe Kundennummer oder, wenn eine davon fehlt, denselben Namen. */
export function findeKunde(liste: GespeicherterKunde[], k: KundeEntwurf): GespeicherterKunde | undefined {
  const n = (s: string) => s.trim().toLowerCase();
  if (!n(k.name)) return undefined;
  return (
    (n(k.kundennummer) ? liste.find((g) => n(g.kundennummer) === n(k.kundennummer)) : undefined) ??
    liste.find((g) => n(g.name) === n(k.name) && (!n(g.kundennummer) || !n(k.kundennummer)))
  );
}

export const istUnveraendert = (g: GespeicherterKunde, k: KundeEntwurf): boolean => FELDER.every((f) => g[f].trim() === k[f].trim());

/** Legt den Kunden an oder aktualisiert ihn; die Liste bleibt nach Namen sortiert. */
export function speichereKunde(liste: GespeicherterKunde[], k: KundeEntwurf): GespeicherterKunde[] {
  const id = findeKunde(liste, k)?.id ?? crypto.randomUUID();
  const felder = Object.fromEntries(FELDER.map((f) => [f, k[f].trim()])) as unknown as KundeEntwurf;
  return [...liste.filter((g) => g.id !== id), { ...felder, id }].sort((a, b) => a.name.localeCompare(b.name, "de"));
}
