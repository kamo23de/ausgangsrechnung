import { EINHEITEN } from "../kern/modell.ts";
import { leerePosition, leererEntwurf, leereStammdaten, type Entwurf, type Stammdaten } from "./entwurf.ts";

/** Ablage im Browser. Gespeicherte Daten können aus einer älteren Version stammen und werden deshalb ergänzt. */
const SCHLUESSEL = { stammdaten: "ausgangsrechnung.stammdaten", entwurf: "ausgangsrechnung.entwurf" };

function lies(schluessel: string): Record<string, unknown> {
  try {
    const wert: unknown = JSON.parse(localStorage.getItem(schluessel) ?? "{}");
    return wert && typeof wert === "object" ? (wert as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Übernimmt nur bekannte Textfelder. */
function ergaenze<T extends object>(vorlage: T, wert: unknown): T {
  const quelle = (wert && typeof wert === "object" ? wert : {}) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(vorlage).map(([k, v]) => [k, typeof v === "string" && typeof quelle[k] === "string" ? quelle[k] : v]),
  ) as T;
}

export const ladeStammdaten = (): Stammdaten => ergaenze(leereStammdaten(), lies(SCHLUESSEL.stammdaten));

export function ladeEntwurf(): Entwurf {
  const leer = leererEntwurf();
  const wert = lies(SCHLUESSEL.entwurf);
  const positionen = Array.isArray(wert.positionen)
    ? wert.positionen
        .map((p) => ergaenze(leerePosition(), p))
        .map((p) => (Object.hasOwn(EINHEITEN, p.einheit) ? p : { ...p, einheit: "Pauschale" as const }))
    : [];
  return {
    ...ergaenze(leer, wert),
    kunde: ergaenze(leer.kunde, wert.kunde),
    rahmen: ergaenze(leer.rahmen, wert.rahmen),
    positionen: positionen.length ? positionen : leer.positionen,
  };
}

/** Meldet false, wenn der Browser das Speichern verweigert (z. B. im privaten Modus). */
export function speichere(art: keyof typeof SCHLUESSEL, wert: object): boolean {
  try {
    localStorage.setItem(SCHLUESSEL[art], JSON.stringify(wert));
    return true;
  } catch {
    return false;
  }
}
