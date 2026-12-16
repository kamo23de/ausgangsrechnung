import { EINHEITEN } from "../kern/modell.ts";
import { istDatum, pruefeRechnung } from "../kern/pruefung.ts";
import { leerePosition, leererEntwurf, leereStammdaten, zuRechnung, type Entwurf, type Stammdaten } from "./entwurf.ts";
import type { GespeicherterKunde } from "./kunden.ts";
import type { Eintrag, Rechnungsinhalt } from "./verzeichnis.ts";

/** Alles, was die Anwendung im Browser ablegt und was eine Sicherung enthält. */
export interface Daten {
  stammdaten: Stammdaten;
  entwurf: Entwurf;
  kunden: GespeicherterKunde[];
  rechnungen: Eintrag[];
}

const VORSATZ = "ausgangsrechnung.";

type Objekt = Record<string, unknown>;
const alsObjekt = (w: unknown): Objekt => (w && typeof w === "object" && !Array.isArray(w) ? (w as Objekt) : {});
const alsListe = (w: unknown): unknown[] => (Array.isArray(w) ? w : []);

/** Übernimmt nur bekannte Textfelder. */
function ergaenze<T extends object>(vorlage: T, wert: unknown): T {
  const quelle = alsObjekt(wert);
  return Object.fromEntries(
    Object.entries(vorlage).map(([k, v]) => [k, typeof v === "string" && typeof quelle[k] === "string" ? quelle[k] : v]),
  ) as T;
}

/** Der Rechnungsinhalt muss sich wenigstens prüfen und summieren lassen, sonst entfällt er. */
function leseInhalt(wert: unknown): { rechnung?: Rechnungsinhalt } {
  if (!wert) return {};
  try {
    const rechnung = wert as Rechnungsinhalt;
    const ganz = { ...rechnung, verkaeufer: zuRechnung(leererEntwurf(), leereStammdaten()).verkaeufer };
    return pruefeRechnung(ganz).every((f) => f.feld.startsWith("verkaeufer.")) ? { rechnung } : {};
  } catch {
    return {};
  }
}

/**
 * Macht aus beliebigen Werten gültige Daten. Nötig, weil der Inhalt aus einer älteren Version,
 * einer beschädigten Ablage oder einer von Hand geänderten Sicherung stammen kann.
 */
const LESER: { [K in keyof Daten]: (wert: unknown) => Daten[K] } = {
  stammdaten: (w) => ergaenze(leereStammdaten(), w),
  entwurf: (w) => {
    const leer = leererEntwurf();
    const o = alsObjekt(w);
    const positionen = alsListe(o.positionen)
      .map((p) => ergaenze(leerePosition(), p))
      .map((p) => (Object.hasOwn(EINHEITEN, p.einheit) ? p : { ...p, einheit: "Pauschale" as const }));
    return {
      ...ergaenze(leer, o),
      kunde: ergaenze(leer.kunde, o.kunde),
      rahmen: ergaenze(leer.rahmen, o.rahmen),
      positionen: positionen.length ? positionen : leer.positionen,
    };
  },
  kunden: (w) =>
    alsListe(w)
      .map((k) => ergaenze({ ...leererEntwurf().kunde, id: crypto.randomUUID() as string }, k))
      .filter((k) => k.name.trim()),
  rechnungen: (w) =>
    alsListe(w).flatMap((e) => {
      const { betragCent } = alsObjekt(e);
      const eintrag = ergaenze({ nummer: "", datum: "", kunde: "", erzeugtAm: "" }, e);
      return eintrag.nummer.trim() && istDatum(eintrag.datum) && istDatum(eintrag.erzeugtAm) && Number.isSafeInteger(betragCent)
        ? [{ ...eintrag, betragCent: betragCent as number, ...leseInhalt(alsObjekt(e).rechnung) }]
        : [];
    }),
};

export function lade<K extends keyof Daten>(art: K): Daten[K] {
  let wert: unknown;
  try {
    wert = JSON.parse(localStorage.getItem(VORSATZ + art) ?? "null");
  } catch {
    // Beschädigt oder gesperrt: mit leeren Daten weiterarbeiten
  }
  return LESER[art](wert);
}

/** Meldet false, wenn der Browser das Speichern verweigert (z. B. im privaten Modus). */
export function speichere<K extends keyof Daten>(art: K, wert: Daten[K]): boolean {
  try {
    localStorage.setItem(VORSATZ + art, JSON.stringify(wert));
    return true;
  } catch {
    return false;
  }
}

/** Ruft zurück, wenn ein anderes Browserfenster diese Daten ändert. */
export function beobachte(art: keyof Daten, geaendert: () => void): () => void {
  const pruefe = (e: StorageEvent) => {
    if (e.key === VORSATZ + art || e.key === null) geaendert();
  };
  addEventListener("storage", pruefe);
  return () => removeEventListener("storage", pruefe);
}

const FORMAT = "ausgangsrechnung-sicherung";
const VERSION = 1;

export function erstelleSicherung(erstelltAm: string): string {
  const daten: Daten = { stammdaten: lade("stammdaten"), entwurf: lade("entwurf"), kunden: lade("kunden"), rechnungen: lade("rechnungen") };
  return JSON.stringify({ format: FORMAT, version: VERSION, erstelltAm, ...daten }, null, 2);
}

/** Liest eine Sicherung, ohne etwas zu ändern. Wirft bei fremden Dateien eine verständliche Meldung. */
export function liesSicherung(text: string): { erstelltAm: string; daten: Daten } {
  let o: Objekt;
  try {
    o = alsObjekt(JSON.parse(text));
  } catch {
    o = {};
  }
  if (o.format !== FORMAT) throw new Error("Das ist keine Sicherung dieser Anwendung.");
  if (typeof o.version !== "number" || o.version > VERSION)
    throw new Error("Diese Sicherung stammt aus einer neueren Version der Anwendung. Bitte lade die Seite neu.");
  return {
    erstelltAm: istDatum(o.erstelltAm) ? (o.erstelltAm as string) : "",
    daten: {
      stammdaten: LESER.stammdaten(o.stammdaten), entwurf: LESER.entwurf(o.entwurf),
      kunden: LESER.kunden(o.kunden), rechnungen: LESER.rechnungen(o.rechnungen),
    },
  };
}

/** Ersetzt alle Daten. Scheitert ein Teil, wird der vorherige Stand wiederhergestellt. */
export function stelleWiederHer(daten: Daten): boolean {
  const arten = Object.keys(LESER) as (keyof Daten)[];
  const vorher = { stammdaten: lade("stammdaten"), entwurf: lade("entwurf"), kunden: lade("kunden"), rechnungen: lade("rechnungen") };
  if (arten.every((a) => speichere(a, daten[a]))) return true;
  for (const a of arten) speichere(a, vorher[a]);
  return false;
}

/** Datum der letzten Sicherung; gehört nicht in die Sicherung selbst. */
export function letzteSicherung(neu?: string): string {
  try {
    if (neu) localStorage.setItem(`${VORSATZ}sicherung`, neu);
    const wert = localStorage.getItem(`${VORSATZ}sicherung`);
    return istDatum(wert) ? wert! : "";
  } catch {
    return "";
  }
}
