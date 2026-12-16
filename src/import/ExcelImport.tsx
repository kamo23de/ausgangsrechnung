import { useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { formatDatum, formatEuro, gesamtbetrag } from "../kern/berechnung.ts";
import type { Rechnung } from "../kern/modell.ts";
import type { Stammdaten } from "../formular/entwurf.ts";
import type { GespeicherterKunde } from "../formular/kunden.ts";
import { findeKonflikt, type Eintrag } from "../formular/verzeichnis.ts";
import { alsDatei, erzeugeDatei, erzeugePdf, ladeEinmaligHerunter, type FertigeDatei } from "../formular/pdf.ts";
import { liesRechnungen, type Blatt, type ImportierteRechnung, type Importfehler } from "./einlesen.ts";
import { packeZip } from "./zip.ts";

interface Props {
  meineDaten: ComponentChildren;
  stammdaten: Stammdaten;
  /** Öffnet und markiert „Meine Daten“, wenn dort etwas fehlt, und meldet dann false. */
  pruefeMeineDaten: () => boolean;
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

export function ExcelImport({ meineDaten, stammdaten, pruefeMeineDaten, kunden, verzeichnis, bestaetigeNummern, trageEin, zeigeVorschau }: Props) {
  const [datei, setDatei] = useState<{ name: string; blaetter: Blatt[] }>();
  const [arbeitet, setArbeitet] = useState(false);
  const [meldung, setMeldung] = useState("");
  const [misslungen, setMisslungen] = useState<Importfehler[]>([]);

  const ergebnis = useMemo(() => datei && liesRechnungen(datei.blaetter, stammdaten, kunden), [datei, stammdaten, kunden]);
  const gueltig = ergebnis?.rechnungen.filter((r) => !r.fehler.length) ?? [];
  const fehlerhaft = (ergebnis?.rechnungen.length ?? 0) - gueltig.length;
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
      setDatei({ name: auswahl.name, blaetter: (await readXlsx(auswahl)) as Blatt[] });
    } catch {
      setDatei(undefined);
      setMeldung(`„${auswahl.name}“ konnte nicht gelesen werden. Bitte eine Excel-Datei im Format .xlsx wählen.`);
    }
  }

  async function vorschau(r: ImportierteRechnung) {
    if (!pruefeMeineDaten()) return;
    setArbeitet(true);
    setMeldung("");
    try {
      zeigeVorschau(await erzeugeDatei(r.rechnung), r.rechnung);
    } catch (e) {
      setMeldung(meldungVon(e));
    } finally {
      setArbeitet(false);
    }
  }

  async function allesHerunterladen() {
    if (!pruefeMeineDaten() || !bestaetigeNummern(gueltig.map((r) => r.rechnung))) return;
    setArbeitet(true);
    setMisslungen([]);
    const erzeugt: Rechnung[] = [];
    const fertige: { name: string; inhalt: Uint8Array }[] = [];
    const fehler: Importfehler[] = [];
    try {
      for (const [i, r] of gueltig.entries()) {
        setMeldung(`Rechnung ${i + 1} von ${gueltig.length} wird erzeugt …`);
        try {
          fertige.push(await erzeugePdf(r.rechnung));
          erzeugt.push(r.rechnung);
        } catch (e) {
          fehler.push({ ort: `Rechnung ${r.rechnung.nummer}`, meldung: meldungVon(e) });
        }
        // Dem Browser Zeit zum Zeichnen geben
        await new Promise((weiter) => setTimeout(weiter));
      }
      if (fertige.length) {
        const name = `${datei!.name.replace(/\.xlsx$/i, "")}_ZUGFeRD.zip`;
        ladeEinmaligHerunter(alsDatei(name, packeZip(fertige), "application/zip"));
        trageEin(erzeugt);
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
            {ergebnis.hinweise.map((h) => <p key={h} class="hinweis">{h}</p>)}
            {ergebnis.allgemein.length > 0 && <Fehlerliste fehler={ergebnis.allgemein} />}
            {ergebnis.rechnungen.length > 0 && (
              <div class="tabelle">
                <table>
                  <thead>
                    <tr><th scope="col">Nummer</th><th scope="col">Datum</th><th scope="col">Kunde</th><th scope="col" class="zahl">Betrag</th><th scope="col"><span class="nur-vorlesen">Aktion</span></th></tr>
                  </thead>
                  <tbody>
                    {ergebnis.rechnungen.map((r) => (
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
                              {findeKonflikt(verzeichnis, r.rechnung) && <span class="fehler block">Nummer schon anders verwendet</span>}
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
          <span>{mehrzahl(gueltig.length, "gültige Rechnung", "gültige Rechnungen")}</span>
          <output>{formatEuro(summe)}</output>
        </p>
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
