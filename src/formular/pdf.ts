import normalUrl from "@expo-google-fonts/source-sans-3/400Regular/SourceSans3_400Regular.ttf?url";
import fettUrl from "@expo-google-fonts/source-sans-3/600SemiBold/SourceSans3_600SemiBold.ttf?url";
import type { Ausgabe } from "../kern/index.ts";
import { istXRechnung, type Rechnung } from "../kern/modell.ts";

async function ladeSchrift(url: string): Promise<Uint8Array> {
  const antwort = await fetch(url);
  if (!antwort.ok) throw new Error(`Schrift konnte nicht geladen werden (${antwort.status}).`);
  return new Uint8Array(await antwort.arrayBuffer());
}

/** Die PDF-Bibliothek wird erst bei Bedarf nachgeladen, damit die Seite schnell startet. */
async function ladeKern() {
  const [kern, normal, fett] = await Promise.all([import("../kern/index.ts"), ladeSchrift(normalUrl), ladeSchrift(fettUrl)]);
  return { kern, schriften: { normal, fett } };
}
let geladen: ReturnType<typeof ladeKern> | undefined;

export interface FertigeDatei {
  name: string;
  url: string;
  /** Eigene PDF-Ansicht, wenn die Datei selbst nicht lesbar ist (XRechnung) */
  ansichtUrl?: string;
}

function holeKern() {
  geladen ??= ladeKern();
  // Nach einem Netzfehler soll der nächste Versuch neu laden.
  geladen.catch(() => (geladen = undefined));
  return geladen;
}

export async function erzeugeInhalt(r: Rechnung): Promise<Ausgabe> {
  const { kern, schriften } = await holeKern();
  return kern.erzeugeRechnung(r, schriften);
}

export const alsDatei = (name: string, inhalt: Uint8Array, typ: string): FertigeDatei => ({
  name,
  url: URL.createObjectURL(new Blob([inhalt as BlobPart], { type: typ })),
});

export async function erzeugeDatei(r: Rechnung): Promise<FertigeDatei> {
  const { name, inhalt, typ } = await erzeugeInhalt(r);
  return alsDatei(name, inhalt, typ);
}

/** Wie erzeugeDatei(), bei einer XRechnung zusätzlich mit lesbarer Ansicht. */
export async function erzeugeVorschau(r: Rechnung): Promise<FertigeDatei> {
  const datei = await erzeugeDatei(r);
  if (!istXRechnung(r)) return datei;
  const { kern, schriften } = await holeKern();
  return { ...datei, ansichtUrl: alsDatei("", await kern.erzeugeAnsicht(r, schriften), "application/pdf").url };
}

export function ladeHerunter({ name, url }: FertigeDatei): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
}

/** Lädt herunter und gibt den Speicher frei, sobald der Browser die Datei sicher übernommen hat. */
export function ladeEinmaligHerunter(d: FertigeDatei): void {
  ladeHerunter(d);
  setTimeout(() => URL.revokeObjectURL(d.url), 60_000);
}
