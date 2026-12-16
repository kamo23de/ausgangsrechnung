import { useEffect, useMemo, useState } from "preact/hooks";
import { pruefeRechnung } from "../kern/pruefung.ts";
import { ExcelImport } from "../import/ExcelImport.tsx";
import { leererEntwurf, zuRechnung, type Stammdaten } from "./entwurf.ts";
import { EinzelRechnung } from "./EinzelRechnung.tsx";
import { MeineDaten } from "./MeineDaten.tsx";
import { kurzeMeldung } from "./meldung.ts";
import type { FertigeDatei } from "./pdf.ts";
import { ladeStammdaten, speichere } from "./speicher.ts";
import { Vorschau } from "./Vorschau.tsx";

const ANSICHTEN = [["#rechnung", "Einzelne Rechnung"], ["#excel", "Excel-Import"]] as const;

export function App() {
  const [ansicht, setAnsicht] = useState(location.hash);
  const [stammdaten, setStammdaten] = useState<Stammdaten>(ladeStammdaten);
  const [zeigeFehler, setZeigeFehler] = useState(false);
  const [gespeichert, setGespeichert] = useState(true);
  const [vorschau, setVorschau] = useState<FertigeDatei>();

  useEffect(() => setGespeichert(speichere("stammdaten", stammdaten)), [stammdaten]);
  useEffect(() => {
    const wechsle = () => setAnsicht(location.hash);
    addEventListener("hashchange", wechsle);
    return () => removeEventListener("hashchange", wechsle);
  }, []);

  const fehler = useMemo(
    () => pruefeRechnung(zuRechnung(leererEntwurf(), stammdaten)).filter((f) => f.feld.startsWith("verkaeufer.")),
    [stammdaten],
  );
  // Beim ersten Besuch offen; später nur noch auf Wunsch oder bei Fehlern
  const [offen, setOffen] = useState(fehler.length > 0);
  const excel = ansicht === "#excel";

  function pruefeMeineDaten(): boolean {
    if (!fehler.length) return true;
    setZeigeFehler(true);
    setOffen(true);
    setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(), 50);
    return false;
  }

  const meineDaten = (
    <MeineDaten
      stammdaten={stammdaten}
      setze={setStammdaten}
      fehlerZu={(feld) => (zeigeFehler ? kurzeMeldung(fehler, feld) : undefined)}
      offen={offen}
      setOffen={setOffen}
    />
  );

  return (
    <>
      <header>
        <h1>Ausgangsrechnung</h1>
        <p>ZUGFeRD-Rechnungen für Kleinunternehmer. Alle Eingaben bleiben in diesem Browser.</p>
        <nav aria-label="Ansicht">
          {ANSICHTEN.map(([ziel, text]) => (
            <a key={ziel} href={ziel} aria-current={(ziel === "#excel") === excel ? "page" : undefined}>{text}</a>
          ))}
        </nav>
      </header>
      {!gespeichert && <p class="fehler">Dieser Browser speichert nichts. Deine Eingaben gehen beim Schließen verloren.</p>}

      {/* Der Import bleibt beim Wechsel erhalten, die Einzelrechnung liegt ohnehin im Speicher. */}
      <main hidden={!excel}>
        <ExcelImport
          meineDaten={excel && meineDaten}
          stammdaten={stammdaten}
          pruefeMeineDaten={pruefeMeineDaten}
          zeigeVorschau={setVorschau}
        />
      </main>
      {!excel && (
        <main>
          <EinzelRechnung
            meineDaten={meineDaten}
            stammdaten={stammdaten}
            zeigeFehler={zeigeFehler}
            setZeigeFehler={setZeigeFehler}
            oeffneMeineDaten={() => setOffen(true)}
            zeigeVorschau={setVorschau}
            setGespeichert={setGespeichert}
          />
        </main>
      )}
      <Vorschau datei={vorschau} schliesse={() => setVorschau(undefined)} />
    </>
  );
}
