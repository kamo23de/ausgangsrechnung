import { useEffect, useMemo, useState } from "preact/hooks";
import { pruefeRechnung } from "../kern/pruefung.ts";
import { ExcelImport } from "../import/ExcelImport.tsx";
import { istXRechnung, type Rechnung } from "../kern/modell.ts";
import { formatDatum, formatEuro } from "../kern/berechnung.ts";
import { DatenAnsicht } from "./DatenAnsicht.tsx";
import { heutigesDatum, leererEntwurf, zuRechnung, type Stammdaten } from "./entwurf.ts";
import { EinzelRechnung } from "./EinzelRechnung.tsx";
import { MeineDaten } from "./MeineDaten.tsx";
import { kurzeMeldung } from "./meldung.ts";
import { ladeHerunter, type FertigeDatei } from "./pdf.ts";
import { lade, speichere } from "./speicher.ts";
import { useAblage } from "./useAblage.ts";
import { findeKonflikt, verzeichne } from "./verzeichnis.ts";
import { Vorschau } from "./Vorschau.tsx";

/** Fehler in „Meine Daten“. Für XRechnung sind dort mehr Angaben Pflicht. */
function pruefeStammdaten(s: Stammdaten, fuerBehoerde: boolean) {
  const leer = leererEntwurf();
  const entwurf = { ...leer, kunde: { ...leer.kunde, leitwegId: fuerBehoerde ? "-" : "" } };
  return pruefeRechnung(zuRechnung(entwurf, s)).filter((f) => f.feld.startsWith("verkaeufer."));
}

const ANSICHTEN = [["#rechnung", "Einzelne Rechnung"], ["#excel", "Excel-Import"], ["#daten", "Daten"]] as const;

export function App() {
  const [ansicht, setAnsicht] = useState(location.hash);
  const [stammdaten, setStammdaten] = useState<Stammdaten>(() => lade("stammdaten"));
  const [zeigeFehler, setZeigeFehler] = useState(false);
  const [gespeichert, setGespeichert] = useState(true);
  const [vorschau, setVorschau] = useState<{ datei: FertigeDatei; rechnung: Rechnung }>();
  const [kunden, aendereKunden] = useAblage("kunden", setGespeichert);
  const [rechnungen, aendereRechnungen] = useAblage("rechnungen", setGespeichert);

  useEffect(() => setGespeichert(speichere("stammdaten", stammdaten)), [stammdaten]);
  useEffect(() => {
    const wechsle = () => setAnsicht(location.hash);
    addEventListener("hashchange", wechsle);
    return () => removeEventListener("hashchange", wechsle);
  }, []);

  const [fuerBehoerde, setFuerBehoerde] = useState(false);
  const fehler = useMemo(() => pruefeStammdaten(stammdaten, fuerBehoerde), [stammdaten, fuerBehoerde]);
  // Beim ersten Besuch offen; später nur noch auf Wunsch oder bei Fehlern
  const [offen, setOffen] = useState(fehler.length > 0);
  const aktiv = ANSICHTEN.find(([ziel]) => ziel === ansicht)?.[0] ?? "#rechnung";
  const excel = aktiv === "#excel";

  function pruefeMeineDaten(fuer: Rechnung[]): boolean {
    const behoerde = fuer.some(istXRechnung);
    setFuerBehoerde(behoerde);
    if (!pruefeStammdaten(stammdaten, behoerde).length) return true;
    setZeigeFehler(true);
    setOffen(true);
    setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(), 50);
    return false;
  }

  /** Fragt nach, wenn eine Nummer schon für eine andere Rechnung vergeben ist. */
  function bestaetigeNummern(neue: Rechnung[]): boolean {
    const konflikte = neue.flatMap((r) => findeKonflikt(rechnungen, r) ?? []);
    if (!konflikte.length) return true;
    const zeilen = konflikte.slice(0, 5).map((k) => `${k.nummer}: ${formatDatum(k.datum)}, ${k.kunde}, ${formatEuro(k.betragCent)}`);
    if (konflikte.length > 5) zeilen.push(`und ${konflikte.length - 5} weitere`);
    return confirm(
      `${konflikte.length === 1 ? "Diese Rechnungsnummer wurde" : "Diese Rechnungsnummern wurden"} bereits für eine andere Rechnung verwendet:\n\n` +
        `${zeilen.join("\n")}\n\nJede Nummer darf nur einmal vergeben werden. Trotzdem erzeugen und den alten Eintrag ersetzen?`,
    );
  }
  const trageEin = (neue: Rechnung[]) => aendereRechnungen((alt) => verzeichne(alt, neue, heutigesDatum()));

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
        <p>ZUGFeRD und XRechnung für Kleinunternehmer. Alle Eingaben bleiben in diesem Browser.</p>
        <nav aria-label="Ansicht">
          {ANSICHTEN.map(([ziel, text]) => (
            <a key={ziel} href={ziel} aria-current={ziel === aktiv ? "page" : undefined}>{text}</a>
          ))}
        </nav>
      </header>
      {!gespeichert && <p class="fehler">Dieser Browser speichert nichts. Deine Eingaben gehen beim Schließen verloren.</p>}

      {/* Der Import bleibt beim Wechsel erhalten, die Einzelrechnung liegt ohnehin im Speicher. */}
      <main hidden={!excel}>
        <ExcelImport
          meineDaten={excel && meineDaten}
          stammdaten={stammdaten}
          uebernehmeEigeneDaten={(daten) => setStammdaten((s) => ({ ...s, ...daten }))}
          pruefeMeineDaten={pruefeMeineDaten}
          kunden={kunden}
          verzeichnis={rechnungen}
          bestaetigeNummern={bestaetigeNummern}
          trageEin={trageEin}
          zeigeVorschau={(datei, rechnung) => setVorschau({ datei, rechnung })}
        />
      </main>
      {aktiv === "#daten" && (
        <main>
          <DatenAnsicht
            stammdaten={stammdaten}
            bestaetigeNummern={bestaetigeNummern}
            trageEin={trageEin}
            kunden={kunden}
            rechnungen={rechnungen}
            aendereKunden={aendereKunden}
            aendereRechnungen={aendereRechnungen}
          />
        </main>
      )}
      {aktiv === "#rechnung" && (
        <main>
          <EinzelRechnung
            meineDaten={meineDaten}
            stammdaten={stammdaten}
            zeigeFehler={zeigeFehler}
            setZeigeFehler={setZeigeFehler}
            oeffneMeineDaten={() => setOffen(true)}
            setFuerBehoerde={setFuerBehoerde}
            kunden={kunden}
            aendereKunden={aendereKunden}
            verzeichnis={rechnungen}
            bestaetigeNummern={bestaetigeNummern}
            trageEin={trageEin}
            zeigeVorschau={(datei, rechnung) => setVorschau({ datei, rechnung })}
            setGespeichert={setGespeichert}
          />
        </main>
      )}
      <Vorschau
        datei={vorschau?.datei}
        herunterladen={() => {
          if (!vorschau || !bestaetigeNummern([vorschau.rechnung])) return;
          ladeHerunter(vorschau.datei);
          trageEin([vorschau.rechnung]);
        }}
        schliesse={() => setVorschau(undefined)}
      />
    </>
  );
}
