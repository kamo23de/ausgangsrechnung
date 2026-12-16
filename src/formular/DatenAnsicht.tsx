import { useState } from "preact/hooks";
import { formatDatum, formatEuro } from "../kern/berechnung.ts";
import { heutigesDatum } from "./entwurf.ts";
import type { GespeicherterKunde } from "./kunden.ts";
import { alsDatei, ladeEinmaligHerunter } from "./pdf.ts";
import { erstelleSicherung, letzteSicherung, liesSicherung, stelleWiederHer } from "./speicher.ts";
import type { Eintrag } from "./verzeichnis.ts";

interface Props {
  kunden: GespeicherterKunde[];
  rechnungen: Eintrag[];
  aendereKunden: (fn: (alt: GespeicherterKunde[]) => GespeicherterKunde[]) => void;
  aendereRechnungen: (fn: (alt: Eintrag[]) => Eintrag[]) => void;
}

export function DatenAnsicht({ kunden, rechnungen, aendereKunden, aendereRechnungen }: Props) {
  const [gesichert, setGesichert] = useState(() => letzteSicherung());
  const [fehler, setFehler] = useState("");
  const neue = rechnungen.filter((r) => r.erzeugtAm > gesichert).length;

  function sichere() {
    const heute = heutigesDatum();
    const inhalt = new TextEncoder().encode(erstelleSicherung(heute));
    ladeEinmaligHerunter(alsDatei(`Ausgangsrechnung_Sicherung_${heute}.json`, inhalt, "application/json"));
    setGesichert(letzteSicherung(heute));
  }

  async function lies(feld: HTMLInputElement) {
    const datei = feld.files?.[0];
    feld.value = "";
    if (!datei) return;
    setFehler("");
    try {
      const { erstelltAm, daten } = liesSicherung(await datei.text());
      const frage =
        `Sicherung${erstelltAm ? ` vom ${formatDatum(erstelltAm)}` : ""} einlesen?\n\n` +
        `Sie enthält: ${daten.stammdaten.name || "keine eigenen Daten"}, Kunden: ${daten.kunden.length}, Rechnungen: ${daten.rechnungen.length}.\n\n` +
        "Alle jetzigen Daten in diesem Browser werden ersetzt.";
      if (!confirm(frage)) return;
      if (!stelleWiederHer(daten)) throw new Error("Der Browser konnte die Daten nicht speichern. Der bisherige Stand ist erhalten.");
      location.reload();
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div class="eingaben">
      <section class="karte">
        <h2>Datensicherung</h2>
        <p>
          Deine Daten liegen nur in diesem Browser. Die Sicherung enthält deine eigenen Daten samt IBAN, die Kundenliste, die Liste der
          erzeugten Rechnungen und den aktuellen Entwurf. Bewahre die Datei an einem sicheren Ort auf. Die PDF-Dateien sind nicht enthalten.
        </p>
        <div class="knopfzeile">
          <button type="button" class="haupt" onClick={sichere}>Sicherung herunterladen</button>
          <label class="dateiwahl">
            Sicherung einlesen
            <input type="file" accept=".json,application/json" onChange={(e) => lies(e.currentTarget)} />
          </label>
        </div>
        <p class="hinweis">
          {gesichert ? `Letzte Sicherung in diesem Browser: ${formatDatum(gesichert)}.` : "In diesem Browser wurde noch keine Sicherung erstellt."}
          {gesichert && neue > 0 && ` Seitdem ${neue === 1 ? "kam eine Rechnung" : `kamen ${neue} Rechnungen`} dazu.`}
        </p>
        <p role="alert" class="fehler">{fehler}</p>
      </section>

      <section class="karte">
        <h2>Kunden</h2>
        {kunden.length === 0 ? (
          <p>Noch keine Kunden gespeichert. Im Formular speicherst du einen Kunden mit „Kunde speichern“.</p>
        ) : (
          <div class="tabelle">
            <table>
              <thead><tr><th scope="col">Name</th><th scope="col">Ort</th><th scope="col">Kundennummer</th><th scope="col"><span class="nur-vorlesen">Aktion</span></th></tr></thead>
              <tbody>
                {kunden.map((k) => (
                  <tr key={k.id}>
                    <td>{k.name}</td><td>{k.ort}</td><td>{k.kundennummer}</td>
                    <td class="zahl">
                      <button
                        type="button"
                        aria-label={`${k.name} löschen`}
                        onClick={() => confirm(`${k.name} aus der Kundenliste löschen?`) && aendereKunden((alt) => alt.filter((a) => a.id !== k.id))}
                      >
                        Löschen
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section class="karte">
        <h2>Erzeugte Rechnungen</h2>
        <p>
          Diese Liste dient nur dazu, die nächste Nummer vorzuschlagen und vor doppelten Nummern zu warnen. Die PDF-Dateien musst du selbst aufbewahren.
        </p>
        {rechnungen.length > 0 && (
          <div class="tabelle">
            <table>
              <thead><tr><th scope="col">Nummer</th><th scope="col">Datum</th><th scope="col">Kunde</th><th scope="col" class="zahl">Betrag</th><th scope="col"><span class="nur-vorlesen">Aktion</span></th></tr></thead>
              <tbody>
                {[...rechnungen].sort((a, b) => b.datum.localeCompare(a.datum) || b.nummer.localeCompare(a.nummer, "de", { numeric: true })).map((r) => (
                  <tr key={r.nummer}>
                    <td>{r.nummer}</td><td>{formatDatum(r.datum)}</td><td>{r.kunde}</td><td class="zahl">{formatEuro(r.betragCent)}</td>
                    <td class="zahl">
                      <button
                        type="button"
                        aria-label={`Rechnung ${r.nummer} aus der Liste entfernen`}
                        onClick={() =>
                          confirm(`Rechnung ${r.nummer} aus der Liste entfernen?\n\nSinnvoll nur für Proberechnungen, die du nicht verschickt hast.`) &&
                          aendereRechnungen((alt) => alt.filter((a) => a.nummer !== r.nummer))
                        }
                      >
                        Entfernen
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
