import { useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { formatDatum, formatEuro, gesamtbetrag } from "../kern/berechnung.ts";
import { istStorno, istXRechnung, type Rechnung } from "../kern/modell.ts";
import { istDatum } from "../kern/pruefung.ts";
import { Feld } from "../formular/Feld.tsx";
import type { Stammdaten } from "../formular/entwurf.ts";
import type { GespeicherterKunde } from "../formular/kunden.ts";
import { findeEintrag, findeKonflikt, type Eintrag } from "../formular/verzeichnis.ts";
import { alsDatei, erzeugeInhalt, erzeugeVorschau, ladeEinmaligHerunter, type FertigeDatei } from "../formular/pdf.ts";
import { liesEigeneDaten, liesRechnungen, type Blatt, type ImportierteRechnung, type Importfehler } from "./einlesen.ts";
import { packeZip } from "./zip.ts";
import { ANGABEN_ICH, BLATT_ICH } from "./spalten.ts";

interface Props {
  meineDaten: ComponentChildren;
  stammdaten: Stammdaten;
  /** Übernimmt ausgefüllte Angaben aus dem Blatt „Ich“ in „Meine Daten“. */
  uebernehmeEigeneDaten: (daten: Partial<Stammdaten>) => void;
  /** Öffnet und markiert „Meine Daten“, wenn dort etwas fehlt, und meldet dann false. */
  pruefeMeineDaten: (fuer: Rechnung[]) => boolean;
  kunden: GespeicherterKunde[];
  verzeichnis: Eintrag[];
  bestaetigeNummern: (neue: Rechnung[]) => boolean;
  trageEin: (neue: Rechnung[]) => void;
  zeigeVorschau: (d: FertigeDatei, r: Rechnung) => void;
}

const Fehlerliste = ({ fehler }: { fehler: Importfehler[] }) => (
  <ul class="fehlerliste">
    {fehler.map((f, i) => (
      <li key={i}><strong>{f.ort}:</strong> {f.meldung}</li>
    ))}
  </ul>
);

const meldungVon = (e: unknown) => (e instanceof Error ? e.message : String(e));
const mehrzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

const ALLE = "alle";
/** Jahr des Rechnungsdatums oder "", wenn das Datum nicht lesbar ist */
const jahrVon = (r: Rechnung) => (istDatum(r.datum) ? r.datum.slice(0, 4) : "");

export function ExcelImport({ meineDaten, stammdaten, uebernehmeEigeneDaten, pruefeMeineDaten, kunden, verzeichnis, bestaetigeNummern, trageEin, zeigeVorschau }: Props) {
  const [datei, setDatei] = useState<{ name: string; blaetter: Blatt[] }>();
  const [jahrWahl, setJahrWahl] = useState("");
  const [auchErzeugte, setAuchErzeugte] = useState(false);
  const [arbeitet, setArbeitet] = useState(false);
  const [meldung, setMeldung] = useState("");
  const [misslungen, setMisslungen] = useState<Importfehler[]>([]);
  const [eigeneHinweise, setEigeneHinweise] = useState<string[]>([]);

  const ergebnis = useMemo(() => datei && liesRechnungen(datei.blaetter, stammdaten, kunden, verzeichnis), [datei, stammdaten, kunden, verzeichnis]);
  const jahre = [...new Set(ergebnis?.rechnungen.map((r) => jahrVon(r.rechnung)).filter(Boolean))].sort().reverse();
  // Ohne eigene Wahl gilt das jüngste Jahr. Rechnungen ohne lesbares Datum erscheinen immer, damit ihr Fehler auffällt.
  const jahr = jahrWahl === ALLE || jahre.includes(jahrWahl) ? jahrWahl : (jahre[0] ?? ALLE);
  const imJahr = ergebnis?.rechnungen.filter((r) => jahr === ALLE || [jahr, ""].includes(jahrVon(r.rechnung))) ?? [];
  const fehlerfrei = imJahr.filter((r) => !r.fehler.length);
  const fehlerhaft = imJahr.length - fehlerfrei.length;
  const erzeugt = fehlerfrei.filter((r) => findeEintrag(verzeichnis, r.rechnung.nummer)).length;
  const gueltig = auchErzeugte ? fehlerfrei : fehlerfrei.filter((r) => !findeEintrag(verzeichnis, r.rechnung.nummer));
  const summe = gueltig.reduce((s, r) => s + gesamtbetrag(r.rechnung), 0);

  async function waehle(feld: HTMLInputElement) {
    const auswahl = feld.files?.[0];
    // Zurücksetzen, damit dieselbe Datei nach einer Korrektur erneut gewählt werden kann
    feld.value = "";
    if (!auswahl) return;
    setMeldung("");
    setMisslungen([]);
    try {
      const { default: readXlsx } = await import("read-excel-file/universal");
      const blaetter = (await readXlsx(auswahl)) as Blatt[];
      setEigeneHinweise(uebernimm(blaetter));
      setDatei({ name: auswahl.name, blaetter });
    } catch {
      setDatei(undefined);
      setEigeneHinweise([]);
      setMeldung(`„${auswahl.name}“ konnte nicht gelesen werden. Bitte eine Excel-Datei im Format .xlsx wählen.`);
    }
  }

  /** Übernimmt das Blatt „Ich“, wenn es ausgefüllt ist, und meldet, was sich geändert hat. */
  function uebernimm(blaetter: Blatt[]): string[] {
    const eigene = liesEigeneDaten(blaetter);
    if (!eigene) return [];
    const geaendert = (Object.keys(eigene.daten) as (keyof Stammdaten)[]).filter((k) => eigene.daten[k] !== stammdaten[k]);
    if (geaendert.length) uebernehmeEigeneDaten(eigene.daten);
    return [
      geaendert.length
        ? `Aus dem Blatt „${BLATT_ICH}“ in „Meine Daten“ übernommen: ${geaendert.map((k) => ANGABEN_ICH[k].titel).join(", ")}.`
        : `„Meine Daten“ stimmen mit dem Blatt „${BLATT_ICH}“ überein.`,
      ...eigene.hinweise,
    ];
  }

  async function vorschau(r: ImportierteRechnung) {
    if (!pruefeMeineDaten([r.rechnung])) return;
    setArbeitet(true);
    setMeldung("");
    try {
      zeigeVorschau(await erzeugeVorschau(r.rechnung), r.rechnung);
    } catch (e) {
      setMeldung(meldungVon(e));
    } finally {
      setArbeitet(false);
    }
  }

  async function allesHerunterladen() {
    const auswahl = gueltig.map((r) => r.rechnung);
    if (!pruefeMeineDaten(auswahl) || !bestaetigeNummern(auswahl)) return;
    setArbeitet(true);
    setMisslungen([]);
    const neue: Rechnung[] = [];
    const fertige: { name: string; inhalt: Uint8Array }[] = [];
    const fehler: Importfehler[] = [];
    try {
      for (const [i, r] of gueltig.entries()) {
        setMeldung(`Rechnung ${i + 1} von ${gueltig.length} wird erzeugt …`);
        try {
          fertige.push(await erzeugeInhalt(r.rechnung));
          neue.push(r.rechnung);
        } catch (e) {
          fehler.push({ ort: `Rechnung ${r.rechnung.nummer}`, meldung: meldungVon(e) });
        }
        // Dem Browser Zeit zum Zeichnen geben
        await new Promise((weiter) => setTimeout(weiter));
      }
      if (fertige.length) {
        const name = `${datei!.name.replace(/\.xlsx$/i, "")}${jahr === ALLE ? "" : `_${jahr}`}_Rechnungen.zip`;
        ladeEinmaligHerunter(alsDatei(name, packeZip(fertige), "application/zip"));
        trageEin(neue);
        setMeldung(`${name} mit ${mehrzahl(fertige.length, "Rechnung", "Rechnungen")} wurde erzeugt.`);
      } else {
        setMeldung("Es konnte keine Rechnung erzeugt werden.");
      }
      setMisslungen(fehler);
    } catch (e) {
      setMeldung(meldungVon(e));
    } finally {
      setArbeitet(false);
    }
  }

  return (
    <div class="seite">
      <div class="eingaben">
        {meineDaten}
        <section class="karte">
          <h2>Excel-Datei</h2>
          <p>
            Lade die <a href={`${import.meta.env.BASE_URL}Rechnungsvorlage.xlsx`} download>Excel-Vorlage</a> herunter, fülle sie aus und wähle sie hier aus.
            Die Datei wird nur in diesem Browser gelesen und nirgendwohin übertragen.
          </p>
          <label class="dateiwahl">
            {datei ? "Andere Datei wählen" : "Excel-Datei wählen"}
            <input type="file" accept=".xlsx" disabled={arbeitet} onChange={(e) => waehle(e.currentTarget)} />
          </label>
          {datei && <span class="dateiname">{datei.name}</span>}
        </section>

        {ergebnis && (
          <section class="karte">
            <h2>Gefundene Rechnungen</h2>
            {[...eigeneHinweise, ...ergebnis.hinweise].map((h) => <p key={h} class="hinweis">{h}</p>)}
            {ergebnis.allgemein.length > 0 && <Fehlerliste fehler={ergebnis.allgemein} />}
            {jahre.length > 0 && (
              <div class="auswahl">
                <Feld label="Jahr" auswahl={[...jahre.map((j) => [j, j] as const), [ALLE, "Alle Jahre"]]} wert={jahr} setze={setJahrWahl} />
                {erzeugt > 0 && (
                  <label class="haken">
                    <input type="checkbox" checked={auchErzeugte} onChange={(e) => setAuchErzeugte(e.currentTarget.checked)} />
                    Bereits erzeugte noch einmal erzeugen
                  </label>
                )}
              </div>
            )}
            {imJahr.length > 0 && (
              <div class="tabelle">
                <table>
                  <thead>
                    <tr><th scope="col">Nummer</th><th scope="col">Datum</th><th scope="col">Kunde</th><th scope="col" class="zahl">Betrag</th><th scope="col"><span class="nur-vorlesen">Aktion</span></th></tr>
                  </thead>
                  <tbody>
                    {imJahr.map((r) => (
                      <tr key={r.zeile} class={r.fehler.length ? "fehlerhaft" : ""}>
                        <td>{r.rechnung.nummer || "–"}</td>
                        {r.fehler.length ? (
                          <td colSpan={4}>
                            {r.rechnung.kunde.name}
                            <Fehlerliste fehler={r.fehler} />
                          </td>
                        ) : (
                          <>
                            <td>{formatDatum(r.rechnung.datum)}</td>
                            <td>
                              {r.rechnung.kunde.name}
                              {r.rechnung.bezug && (
                                <span class="hinweis block">{istStorno(r.rechnung) ? "Storno zu" : "Ersetzt"} {r.rechnung.bezug.nummer}</span>
                              )}
                              {istXRechnung(r.rechnung) && <span class="hinweis block">XRechnung</span>}
                              {findeKonflikt(verzeichnis, r.rechnung)
                                ? <span class="fehler block">Weicht von der erzeugten Rechnung mit dieser Nummer ab</span>
                                : findeEintrag(verzeichnis, r.rechnung.nummer) && <span class="hinweis block">Bereits erzeugt</span>}
                            </td>
                            <td class="zahl">{formatEuro(gesamtbetrag(r.rechnung))}</td>
                            <td class="zahl">
                              <button type="button" disabled={arbeitet} onClick={() => vorschau(r)} aria-label={`Vorschau von Rechnung ${r.rechnung.nummer}`}>Vorschau</button>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      <aside>
        <p class="summe">
          <span>{mehrzahl(gueltig.length, "Rechnung", "Rechnungen")}{" "}im Download{""}</span>
          <output>{formatEuro(summe)}</output>
        </p>
        {erzeugt > 0 && !auchErzeugte && (
          <p class="hinweis">{erzeugt === 1 ? "1 bereits erzeugte Rechnung wird" : `${erzeugt} bereits erzeugte Rechnungen werden`} übersprungen.</p>
        )}
        {fehlerhaft > 0 && (
          <p class="fehler">
            {mehrzahl(fehlerhaft, "Rechnung hat", "Rechnungen haben")} Fehler und {fehlerhaft === 1 ? "fehlt" : "fehlen"} im Download.
          </p>
        )}
        <button type="button" class="haupt" disabled={arbeitet || !gueltig.length} onClick={allesHerunterladen}>
          {gueltig.length > 1 ? `${gueltig.length} Rechnungen als ZIP` : "Als ZIP herunterladen"}
        </button>
        <p role="status" class="hinweis">{meldung}</p>
        {misslungen.length > 0 && <Fehlerliste fehler={misslungen} />}
      </aside>
    </div>
  );
}
