import normalUrl from "@expo-google-fonts/source-sans-3/400Regular/SourceSans3_400Regular.ttf?url";
import fettUrl from "@expo-google-fonts/source-sans-3/600SemiBold/SourceSans3_600SemiBold.ttf?url";
import beispiel from "../beispiele/workshop.json";
import { dateiname, erzeugeRechnung, type Rechnung } from "./kern/index.ts";

async function ladeSchrift(url: string): Promise<Uint8Array> {
  const antwort = await fetch(url);
  if (!antwort.ok) throw new Error(`Schrift konnte nicht geladen werden (${antwort.status}).`);
  return new Uint8Array(await antwort.arrayBuffer());
}

const status = document.querySelector<HTMLElement>("#status")!;

document.querySelector("#erzeugen")!.addEventListener("click", async () => {
  status.textContent = "Wird erzeugt …";
  try {
    const rechnung = beispiel as Rechnung;
    const [normal, fett] = await Promise.all([ladeSchrift(normalUrl), ladeSchrift(fettUrl)]);
    const pdf = await erzeugeRechnung(rechnung, { normal, fett });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([pdf as BlobPart], { type: "application/pdf" }));
    link.download = link.textContent = dateiname(rechnung);
    status.replaceChildren(link, ` (${Math.round(pdf.length / 1024)} KB)`);
  } catch (e) {
    status.textContent = e instanceof Error ? e.message : String(e);
  }
});
