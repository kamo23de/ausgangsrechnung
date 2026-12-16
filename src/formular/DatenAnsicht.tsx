import { useState } from "preact/hooks";
import { formatDatum, formatEuro } from "../kern/berechnung.ts";
import type { Rechnung } from "../kern/modell.ts";
import { heutigesDatum, korrekturEntwurf, leererEntwurf, zuRechnung, type Stammdaten } from "./entwurf.ts";
import { StornoDialog } from "./StornoDialog.tsx";
import type { GespeicherterKunde } from "./kunden.ts";
import { alsDatei, ladeEinmaligHerunter } from "./pdf.ts";
import { erstelleSicherung, lade, letzteSicherung, liesSicherung, speichere, stelleWiederHer } from "./speicher.ts";
import { findeFolge, naechsteNummer, type Eintrag } from "./verzeichnis.ts";

interface Props {
  stammdaten: Stammdaten;
  bestaetigeNummern: (neue: Rechnung[]) => boolean;
  trageEin: (neue: Rechnung[]) => void;
  kunden: GespeicherterKunde[];
  rechnungen: Eintrag[];
  aendereKunden: (fn: (alt: GespeicherterKunde[]) => GespeicherterKunde[]) => void;
  aendereRechnungen: (fn: (alt: Eintrag[]) => Eintrag[]) => void;
}

/** Was mit dieser Rechnung geschehen ist oder worauf sie sich bezieht */
function verlauf(liste: Eintrag[], e: Eintrag): string {
  const bezug = e.rechnung?.bezug;
  const storno = findeFolge(liste, e.nummer, "storno");
  const korrektur = findeFolge(liste, e.nummer, "korrektur");
  return [
    bezug && (bezug.art === "storno" ? `Storno zu ${bezug.nummer}` : `Ersetzt ${bezug.nummer}`),
    storno && `Storniert durch ${storno.nummer}`,
    korrektur && `Ersetzt durch ${korrektur.nummer}`,
  ].filter(Boolean).join(", ");
}

export function DatenAnsicht({ stammdaten, bestaetigeNummern, trageEin, kunden, rechnungen, aendereKunden, aendereRechnungen }: Props) {
  const [gesichert, setGesichert] = useState(() => letzteSicherung());
  const [zuStornieren, setZuStornieren] = useState<Rechnung>();
  const [storniert, setStorniert] = useState("");
  const [fehler, setFehler] = useState("");
  const neue = rechnungen.filter((r) => r.erzeugtAm > gesichert).length;

  function korrigiere(e: Eintrag) {
    const entwurf = lade("entwurf");
    const begonnen = entwurf.kunde.name.trim() || entwurf.positionen.some((p) => p.bezeichnung.trim());
    if (begonnen && !confirm("Korrigierte Rechnung vorbereiten? Die aktuellen Eingaben im Formular werden ersetzt.")) return;
    if (!speichere("entwurf", korrekturEntwurf(e.rechnung!, naechsteNummer(rechnungen, heutigesDatum())))) return;
    location.hash = "#rechnung";
  }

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
          erzeugten Rechnungen und den aktuellen Entwurf. Bewahre die Datei an einem sicheren Ort auf. Die Rechnungsdateien sind nicht enthalten.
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
          Hier stornierst du eine fehlerhafte Rechnung und stellst sie danach korrigiert neu aus. Außerdem schlägt die Liste die nächste Nummer vor und
          warnt vor doppelten. Die Rechnungsdateien musst du selbst aufbewahren.
        </p>
        {storniert && <p role="status">{storniert}</p>}
        {rechnungen.some((r) => !r.rechnung) && (
          <p class="hinweis">
            Bei Rechnungen ohne „Stornieren“ fehlt der Inhalt, weil sie mit einer früheren Version erzeugt wurden. Erzeuge sie unverändert noch einmal,
            dann lassen sie sich stornieren. Verschicke sie dabei nicht erneut.
          </p>
        )}
        {rechnungen.length > 0 && (
          <div class="tabelle">
            <table>
              <thead><tr><th scope="col">Nummer</th><th scope="col">Datum</th><th scope="col">Kunde</th><th scope="col" class="zahl">Betrag</th><th scope="col"><span class="nur-vorlesen">Aktion</span></th></tr></thead>
              <tbody>
                {[...rechnungen].sort((a, b) => b.datum.localeCompare(a.datum) || b.nummer.localeCompare(a.nummer, "de", { numeric: true })).map((r) => (
                  <tr key={r.nummer}>
                    <td>{r.nummer}</td><td>{formatDatum(r.datum)}</td>
                    <td>
                      {r.kunde}
                      {verlauf(rechnungen, r) && <span class="hinweis block">{verlauf(rechnungen, r)}</span>}
                    </td>
                    <td class="zahl">{formatEuro(r.betragCent)}</td>
                    <td class="zahl">
                      {r.rechnung && r.rechnung.bezug?.art !== "storno" && !findeFolge(rechnungen, r.nummer, "storno") && (
                        <button
                          type="button"
                          aria-label={`Rechnung ${r.nummer} stornieren`}
                          onClick={() => setZuStornieren({ ...r.rechnung!, verkaeufer: zuRechnung(leererEntwurf(), stammdaten).verkaeufer })}
                        >
                          Stornieren
                        </button>
                      )}
                      {r.rechnung && findeFolge(rechnungen, r.nummer, "storno") && !findeFolge(rechnungen, r.nummer, "korrektur") && (
                        <button type="button" aria-label={`Rechnung ${r.nummer} korrigiert neu ausstellen`} onClick={() => korrigiere(r)}>Korrigieren</button>
                      )}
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

      {zuStornieren && (
        <StornoDialog
          key={zuStornieren.nummer}
          original={zuStornieren}
          vorschlag={naechsteNummer(rechnungen, heutigesDatum())}
          bestaetigeNummern={bestaetigeNummern}
          erledigt={(storno) => {
            trageEin([storno]);
            setStorniert(`Stornorechnung ${storno.nummer} wurde erzeugt. Mit „Korrigieren“ stellst du Rechnung ${zuStornieren.nummer} berichtigt neu aus.`);
            setZuStornieren(undefined);
          }}
          schliesse={() => setZuStornieren(undefined)}
        />
      )}
    </div>
  );
}
