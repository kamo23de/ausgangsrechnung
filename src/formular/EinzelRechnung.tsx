import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { EINHEITEN, istXRechnung, type Einheit, type Rechnung } from "../kern/modell.ts";
import { formatBezug, formatDatum, formatEuro, positionsbetrag } from "../kern/berechnung.ts";
import { istLeitwegId, pruefeRechnung } from "../kern/pruefung.ts";
import { kurzeMeldung } from "./meldung.ts";
import {
  faelligkeit, leerePosition, leererEntwurf, leseCent, leseZahl, zuRechnung,
  type Entwurf, type PositionEntwurf, type Stammdaten,
} from "./entwurf.ts";
import { findeKunde, istUnveraendert, ohneId, speichereKunde, type GespeicherterKunde } from "./kunden.ts";
import { lade, speichere } from "./speicher.ts";
import { findeEintrag, naechsteNummer, type Eintrag } from "./verzeichnis.ts";
import { erzeugeDatei, erzeugeVorschau, ladeEinmaligHerunter, type FertigeDatei } from "./pdf.ts";
import { LAENDER } from "./laender.ts";
import { Abschnitt, Feld } from "./Feld.tsx";

const EINHEIT_AUSWAHL = Object.keys(EINHEITEN).map((e) => [e, e] as const);
const euro = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2 });

/** Positionsbetrag in Cent oder NaN, solange Menge oder Preis nicht lesbar sind */
function betrag(p: PositionEntwurf): number {
  const menge = leseZahl(p.menge);
  const einzelpreisCent = leseCent(p.preis);
  if (Number.isNaN(menge) || Number.isNaN(einzelpreisCent)) return NaN;
  return positionsbetrag({ bezeichnung: "", menge, einheit: p.einheit, einzelpreisCent });
}

interface Props {
  meineDaten: ComponentChildren;
  stammdaten: Stammdaten;
  zeigeFehler: boolean;
  setZeigeFehler: (zeige: boolean) => void;
  oeffneMeineDaten: () => void;
  /** Für XRechnung sind unter „Meine Daten“ weitere Angaben Pflicht. */
  setFuerBehoerde: (ja: boolean) => void;
  kunden: GespeicherterKunde[];
  aendereKunden: (fn: (alt: GespeicherterKunde[]) => GespeicherterKunde[]) => void;
  verzeichnis: Eintrag[];
  bestaetigeNummern: (neue: Rechnung[]) => boolean;
  trageEin: (neue: Rechnung[]) => void;
  zeigeVorschau: (d: FertigeDatei, r: Rechnung) => void;
  setGespeichert: (ok: boolean) => void;
}

export function EinzelRechnung({
  meineDaten, stammdaten, zeigeFehler, setZeigeFehler, oeffneMeineDaten, setFuerBehoerde, kunden, aendereKunden,
  verzeichnis, bestaetigeNummern, trageEin, zeigeVorschau, setGespeichert,
}: Props) {
  const [entwurf, setEntwurf] = useState<Entwurf>(() => lade("entwurf"));
  const [arbeitet, setArbeitet] = useState(false);
  const [meldung, setMeldung] = useState("");
  const formular = useRef<HTMLFormElement>(null);

  useEffect(() => setGespeichert(speichere("entwurf", entwurf)), [entwurf]);
  useEffect(() => setMeldung(""), [stammdaten, entwurf]);

  const rechnung = useMemo(() => zuRechnung(entwurf, stammdaten), [entwurf, stammdaten]);
  const fehler = useMemo(() => pruefeRechnung(rechnung), [rechnung]);
  const xrechnung = istXRechnung(rechnung);
  useEffect(() => setFuerBehoerde(xrechnung), [xrechnung]);
  const fehlerZu = (feld: string) => (zeigeFehler ? kurzeMeldung(fehler, feld) : undefined);
  const summe = entwurf.positionen.reduce((s, p) => s + (betrag(p) || 0), 0);

  const vorschlag = entwurf.nummer ? "" : naechsteNummer(verzeichnis, entwurf.datum);
  const vergeben = findeEintrag(verzeichnis, entwurf.nummer);
  const bekannt = findeKunde(kunden, entwurf.kunde);
  const setzeNummer = (nummer: string) => setEntwurf((e) => ({ ...e, nummer }));

  // Bausteine für die Felder der einzelnen Bereiche
  const kopf = (k: "nummer" | "datum" | "leistungVon" | "leistungBis") => ({
    wert: entwurf[k],
    setze: (w: string) => setEntwurf((e) => ({ ...e, [k]: w })),
    fehler: fehlerZu(k),
  });
  const kunde = (k: keyof Entwurf["kunde"]) => ({
    wert: entwurf.kunde[k],
    setze: (w: string) => setEntwurf((e) => ({ ...e, kunde: { ...e.kunde, [k]: w } })),
    fehler: fehlerZu(`kunde.${k}`),
  });
  const rahmen = (k: keyof Entwurf["rahmen"]) => ({
    wert: entwurf.rahmen[k],
    setze: (w: string) => setEntwurf((e) => ({ ...e, rahmen: { ...e.rahmen, [k]: w } })),
  });
  const aenderePosition = (id: string, teil: Partial<PositionEntwurf>) =>
    setEntwurf((e) => ({ ...e, positionen: e.positionen.map((p) => (p.id === id ? { ...p, ...teil } : p)) }));

  function verschiebe(index: number, um: number) {
    setEntwurf((e) => {
      const positionen = [...e.positionen];
      const [p] = positionen.splice(index, 1);
      positionen.splice(index + um, 0, p!);
      return { ...e, positionen };
    });
  }

  async function erzeuge(wie: typeof erzeugeDatei, danach: (d: FertigeDatei) => void) {
    if (fehler.length) {
      setZeigeFehler(true);
      if (fehler.some((f) => f.feld.startsWith("verkaeufer."))) oeffneMeineDaten();
      setMeldung(fehler.length === 1 ? "Eine Angabe fehlt oder ist ungültig." : `${fehler.length} Angaben fehlen oder sind ungültig.`);
      // Erst nach dem Neuzeichnen sind die Felder markiert
      setTimeout(() => formular.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(), 50);
      return;
    }
    setArbeitet(true);
    setMeldung("");
    try {
      danach(await wie(rechnung));
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : String(e));
    } finally {
      setArbeitet(false);
    }
  }

  const herunterladen = () =>
    erzeuge(erzeugeDatei, (d) => {
      if (!bestaetigeNummern([rechnung])) return;
      ladeEinmaligHerunter(d);
      trageEin([rechnung]);
      setMeldung(`${d.name} wurde erzeugt.`);
    });

  function neueRechnung() {
    if (!confirm("Neue Rechnung beginnen? Die aktuellen Eingaben werden gelöscht, deine eigenen Daten bleiben.")) return;
    const leer = leererEntwurf();
    // Ein Muster gibt es erst, wenn schon eine Rechnung erzeugt wurde.
    setEntwurf({ ...leer, nummer: verzeichnis.length ? naechsteNummer(verzeichnis, leer.datum) : "" });
    setZeigeFehler(false);
  }

  const datumsfeld = { type: "date" } as const;

  return (
      <form ref={formular} class="seite" noValidate onSubmit={(e) => e.preventDefault()}>
        <div class="eingaben">
          {meineDaten}

          <Abschnitt titel="Rechnung">
            {rechnung.bezug && (
              <div class="breit">
                <p>{formatBezug(rechnung.bezug)}</p>
                <button type="button" class="klein" onClick={() => setEntwurf((e) => ({ ...e, ersetztNummer: "", ersetztDatum: "" }))}>
                  Bezug entfernen
                </button>
              </div>
            )}
            <Feld
              label="Rechnungsnummer"
              pflicht
              {...kopf("nummer")}
              hinweis={vergeben && `Am ${formatDatum(vergeben.erzeugtAm)} erzeugt für ${vergeben.kunde}, ${formatEuro(vergeben.betragCent)}.`}
              zusatz={vorschlag && <button type="button" class="klein" onClick={() => setzeNummer(vorschlag)}>{vorschlag} übernehmen</button>}
            />
            <Feld label="Rechnungsdatum" pflicht {...kopf("datum")} eingabe={datumsfeld} />
            <Feld label="Leistungsdatum oder Beginn" pflicht {...kopf("leistungVon")} eingabe={datumsfeld} />
            <Feld label="Ende der Leistung" hinweis="Nur bei mehrtägigen Leistungen" {...kopf("leistungBis")} eingabe={datumsfeld} />
            <Feld
              label="Fällig am"
              wert={faelligkeit(entwurf, stammdaten)}
              setze={(w) => setEntwurf((e) => ({ ...e, faelligAm: w }))}
              fehler={fehlerZu("faelligAm")}
              hinweis={entwurf.faelligAm ? "Von Hand gesetzt. Leeren, um das Zahlungsziel zu verwenden." : "Aus deinem Zahlungsziel berechnet"}
              eingabe={datumsfeld}
            />
          </Abschnitt>

          <Abschnitt titel="Kunde">
            {kunden.length > 0 && (
              <Feld
                label="Aus der Kundenliste"
                klasse="breit"
                auswahl={[["", "Kunde auswählen …"], ...kunden.map((k) => [k.id, k.ort ? `${k.name}, ${k.ort}` : k.name] as const)]}
                wert={kunden.find((k) => istUnveraendert(k, entwurf.kunde))?.id ?? ""}
                setze={(id) => {
                  const k = kunden.find((g) => g.id === id);
                  if (k) setEntwurf((e) => ({ ...e, kunde: ohneId(k) }));
                }}
              />
            )}
            <Feld label="Name oder Firma" pflicht klasse="breit" {...kunde("name")} />
            <Feld label="Ansprechperson" {...kunde("ansprechpartner")} />
            <Feld label="Kundennummer" {...kunde("kundennummer")} />
            <Feld label="Straße und Hausnummer" pflicht klasse="breit" {...kunde("strasse")} />
            <Feld label="PLZ" pflicht {...kunde("plz")} />
            <Feld label="Ort" pflicht {...kunde("ort")} />
            <Feld
              label="Land"
              auswahl={LAENDER}
              {...kunde("land")}
              hinweis={entwurf.kunde.land === "DE" ? undefined : "Bei Kunden im Ausland können andere Steuerregeln gelten. Bitte vorab klären."}
            />
            <Feld label="E-Mail" {...kunde("email")} eingabe={{ type: "email" }} />
            <Feld label="USt-IdNr." {...kunde("ustIdNr")} />
            <Feld
              label="Leitweg-ID"
              klasse="breit"
              {...kunde("leitwegId")}
              hinweis={
                !xrechnung ? "Nur für Behörden. Mit Leitweg-ID entsteht eine XRechnung."
                : istLeitwegId(entwurf.kunde.leitwegId) === undefined ? "Das hat nicht den Aufbau einer Leitweg-ID und wird als Käuferreferenz übernommen."
                : "Diese Rechnung wird als XRechnung (XML) erzeugt."
              }
            />
            <Feld label="Lieferantennummer" klasse="breit" hinweis="Nummer, unter der dich dieser Kunde führt. Nur nötig, wenn er sie verlangt." {...kunde("lieferantennummer")} />
            {entwurf.kunde.name.trim() && !(bekannt && istUnveraendert(bekannt, entwurf.kunde)) && (
              <div class="breit">
                <button type="button" class="klein" onClick={() => aendereKunden((alt) => speichereKunde(alt, entwurf.kunde))}>
                  {bekannt ? `Änderungen an ${bekannt.name} speichern` : "Kunde speichern"}
                </button>
              </div>
            )}
          </Abschnitt>

          <Abschnitt titel="Auftrag oder Workshop">
            <Feld label="Titel" klasse="breit" {...rahmen("titel")} eingabe={{ placeholder: "z. B. Workshop „Agiles Arbeiten im Team“" }} />
            <Feld label="Ort der Leistung" klasse="breit" {...rahmen("ort")} />
            <Feld label="Angebotsnummer" {...rahmen("angebotsnummer")} />
            <Feld label="Bestellnummer des Kunden" {...rahmen("bestellnummer")} />
            <Feld label="Freitext" mehrzeilig klasse="breit" hinweis="Erscheint am Ende der Rechnung" {...rahmen("freitext")} />
          </Abschnitt>

          <fieldset>
            <legend>Positionen</legend>
            <ol class="positionen">
              {entwurf.positionen.map((p, i) => {
                const feld = (k: "bezeichnung" | "beschreibung" | "menge" | "preis") => ({
                  wert: p[k],
                  setze: (w: string) => aenderePosition(p.id, { [k]: w }),
                  fehler: fehlerZu(`positionen[${i}].${k === "preis" ? "einzelpreisCent" : k}`),
                });
                const wert = betrag(p);
                return (
                  <li key={p.id} aria-label={`Position ${i + 1}`}>
                    <div class="position">
                      <Feld label="Bezeichnung" pflicht klasse="voll" {...feld("bezeichnung")} />
                      <Feld label="Beschreibung" klasse="voll" {...feld("beschreibung")} />
                      <Feld label="Menge" pflicht {...feld("menge")} eingabe={{ inputMode: "decimal" }} />
                      <Feld
                        label="Einheit"
                        auswahl={EINHEIT_AUSWAHL}
                        wert={p.einheit}
                        setze={(w) => aenderePosition(p.id, { einheit: w as Einheit })}
                      />
                      <Feld
                        label="Einzelpreis in €"
                        pflicht
                        {...feld("preis")}
                        eingabe={{
                          inputMode: "decimal",
                          placeholder: "0,00",
                          // Zeigt, wie die Eingabe verstanden wurde
                          onBlur: () => {
                            const cent = leseCent(p.preis);
                            if (!Number.isNaN(cent)) aenderePosition(p.id, { preis: euro.format(cent / 100) });
                          },
                        }}
                      />
                      <p class="betrag">
                        <span>Betrag</span>
                        {Number.isNaN(wert) ? "–" : formatEuro(wert)}
                      </p>
                    </div>
                    <div class="aktionen">
                      <button type="button" disabled={i === 0} onClick={() => verschiebe(i, -1)} aria-label={`Position ${i + 1} nach oben`}>↑</button>
                      <button type="button" disabled={i === entwurf.positionen.length - 1} onClick={() => verschiebe(i, 1)} aria-label={`Position ${i + 1} nach unten`}>↓</button>
                      <button
                        type="button"
                        disabled={entwurf.positionen.length === 1}
                        onClick={() => setEntwurf((e) => ({ ...e, positionen: e.positionen.filter((q) => q.id !== p.id) }))}
                        aria-label={`Position ${i + 1} entfernen`}
                      >
                        Entfernen
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
            <button type="button" onClick={() => setEntwurf((e) => ({ ...e, positionen: [...e.positionen, leerePosition()] }))}>
              Position hinzufügen
            </button>
          </fieldset>
        </div>

        <aside>
          <p class="summe">
            <span>Gesamtbetrag</span>
            <output>{formatEuro(summe)}</output>
          </p>
          <p class="hinweis nur-breit">Ohne Umsatzsteuer nach § 19 UStG. Der Hinweis steht automatisch auf der Rechnung.</p>
          <button type="button" class="haupt" disabled={arbeitet} onClick={herunterladen}>{xrechnung ? "XRechnung herunterladen" : "Rechnung herunterladen"}</button>
          <button type="button" disabled={arbeitet} onClick={() => erzeuge(erzeugeVorschau, (d) => zeigeVorschau(d, rechnung))}>Vorschau</button>
          <button type="button" onClick={neueRechnung}>Neue Rechnung</button>
          <p role="status" class={zeigeFehler && fehler.length ? "fehler" : "hinweis"}>{arbeitet ? "Wird erzeugt …" : meldung}</p>
        </aside>
      </form>
  );
}
