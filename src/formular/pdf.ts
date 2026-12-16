import normalUrl from "@expo-google-fonts/source-sans-3/400Regular/SourceSans3_400Regular.ttf?url";
import fettUrl from "@expo-google-fonts/source-sans-3/600SemiBold/SourceSans3_600SemiBold.ttf?url";
import type { Rechnung } from "../kern/modell.ts";

async function ladeSchrift(url: string): Promise<Uint8Array> {
  const antwort = await fetch(url);
  if (!antwort.ok) throw new Error(`Schrift konnte nicht geladen werden (${antwort.status}).`);
  return new Uint8Array(await antwort.arrayBuffer());
}

export interface FertigeDatei {
  name: string;
  url: string;
}

/** Erzeugt die ZUGFeRD-Datei. Die PDF-Bibliothek wird erst hier nachgeladen, damit die Seite schnell startet. */
export async function erzeugeDatei(r: Rechnung): Promise<FertigeDatei> {
  const [{ erzeugeRechnung, dateiname }, normal, fett] = await Promise.all([
    import("../kern/index.ts"),
    ladeSchrift(normalUrl),
    ladeSchrift(fettUrl),
  ]);
  const pdf = await erzeugeRechnung(r, { normal, fett });
  return { name: dateiname(r), url: URL.createObjectURL(new Blob([pdf as BlobPart], { type: "application/pdf" })) };
}

export function ladeHerunter({ name, url }: FertigeDatei): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
}
