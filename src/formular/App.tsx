import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { EINHEITEN, type Einheit } from "../kern/modell.ts";
import { formatEuro, positionsbetrag } from "../kern/berechnung.ts";
import { pruefeRechnung } from "../kern/pruefung.ts";
import {
  faelligkeit, leerePosition, leererEntwurf, leseCent, leseZahl, zuRechnung,
  type Entwurf, type PositionEntwurf, type Stammdaten,
} from "./entwurf.ts";
import { ladeEntwurf, ladeStammdaten, speichere } from "./speicher.ts";
import { erzeugeDatei, ladeHerunter, type FertigeDatei } from "./pdf.ts";
import { Abschnitt, Feld } from "./Feld.tsx";

const LAENDER = (() => {
  const namen = new Intl.DisplayNames("de", { type: "region" });
  const codes = "AT BE BG CH CY CZ DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK US".split(" ");
  const rest = codes.map((c) => [c, namen.of(c) ?? c] as const).sort((a, b) => a[1].localeCompare(b[1], "de"));
  return [["DE", "Deutschland"] as const, ...rest];
})();
const EINHEIT_AUSWAHL = Object.keys(EINHEITEN).map((e) => [e, e] as const);
const euro = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2 });

/** Positionsbetrag in Cent oder NaN, solange Menge oder Preis nicht lesbar sind */
function betrag(p: PositionEntwurf): number {
  const menge = leseZahl(p.menge);
  const einzelpreisCent = leseCent(p.preis);
  if (Number.isNaN(menge) || Number.isNaN(einzelpreisCent)) return NaN;
  return positionsbetrag({ bezeichnung: "", menge, einheit: p.einheit, einzelpreisCent });
}

export function App() {
  const [stammdaten, setStammdaten] = useState<Stammdaten>(ladeStammdaten);
  const [entwurf, setEntwurf] = useState<Entwurf>(ladeEntwurf);
  const [zeigeFehler, setZeigeFehler] = useState(false);
  const [gespeichert, setGespeichert] = useState(true);
  const [arbeitet, setArbeitet] = useState(false);
  const [meldung, setMeldung] = useState("");
  const [vorschau, setVorschau] = useState<FertigeDatei>();
  const formular = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => setGespeichert(speichere("stammdaten", stammdaten)), [stammdaten]);
  useEffect(() => setGespeichert(speichere("entwurf", entwurf)), [entwurf]);
  useEffect(() => setMeldung(""), [stammdaten, entwurf]);
  useEffect(() => {
    if (!vorschau) return;
    dialog.current?.showModal();
    return () => URL.revokeObjectURL(vorschau.url);
  }, [vorschau]);

  const rechnung = useMemo(() => zuRechnung(entwurf, stammdaten), [entwurf, stammdaten]);
  const fehler = useMemo(() => pruefeRechnung(rechnung), [rechnung]);
  // Direkt am Feld ist klar, wen die Meldung betrifft, deshalb ohne „Verkäufer:“ usw.
  const fehlerZu = (feld: string) =>
    zeigeFehler ? fehler.find((f) => f.feld === feld)?.meldung.replace(/^(Verkäufer|Kunde|Position \d+): /, "") : undefined;
  const stammdatenFehlen = fehler.some((f) => f.feld.startsWith("verkaeufer."));
  // Beim ersten Besuch offen; später nur noch auf Wunsch oder bei Fehlern
  const [stammdatenOffen, setStammdatenOffen] = useState(stammdatenFehlen);
  const summe = entwurf.positionen.reduce((s, p) => s + (betrag(p) || 0), 0);

  // Bausteine für die Felder der einzelnen Bereiche
  const stamm = (k: keyof Stammdaten) => ({
    wert: stammdaten[k],
    setze: (w: string) => setStammdaten((s) => ({ ...s, [k]: w })),
    fehler: fehlerZu(`verkaeufer.${k}`),
  });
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

  async function erzeuge(danach: (d: FertigeDatei) => void) {
    if (fehler.length) {
      setZeigeFehler(true);
      if (stammdatenFehlen) setStammdatenOffen(true);
      setMeldung(fehler.length === 1 ? "Eine Angabe fehlt oder ist ungültig." : `${fehler.length} Angaben fehlen oder sind ungültig.`);
      // Erst nach dem Neuzeichnen sind die Felder markiert
      setTimeout(() => formular.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(), 50);
      return;
    }
    setArbeitet(true);
    setMeldung("");
    try {
      danach(await erzeugeDatei(rechnung));
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : String(e));
    } finally {
      setArbeitet(false);
    }
  }

  const herunterladen = () =>
    erzeuge((d) => {
      ladeHerunter(d);
      setMeldung(`${d.name} wurde erzeugt.`);
      setTimeout(() => URL.revokeObjectURL(d.url), 60_000);
    });

  function neueRechnung() {
    if (!confirm("Neue Rechnung beginnen? Die aktuellen Eingaben werden gelöscht, deine eigenen Daten bleiben.")) return;
    setEntwurf(leererEntwurf());
    setZeigeFehler(false);
  }

  const datumsfeld = { type: "date" } as const;

  return (
    <>
      <header>
        <h1>Ausgangsrechnung</h1>
        <p>ZUGFeRD-Rechnungen für Kleinunternehmer. Alle Eingaben bleiben in diesem Browser.</p>
      </header>

      <form ref={formular} class="seite" noValidate onSubmit={(e) => e.preventDefault()}>
        <div class="eingaben">
          <details open={stammdatenOffen} onToggle={(e) => setStammdatenOffen(e.currentTarget.open)}>
            <summary>
              Meine Daten <span>{stammdaten.name || "noch nicht ausgefüllt"}</span>
            </summary>
            <Abschnitt titel="Name und Anschrift">
              <Feld label="Name oder Firma" pflicht klasse="breit" {...stamm("name")} />
              <Feld label="Straße und Hausnummer" pflicht klasse="breit" {...stamm("strasse")} />
              <Feld label="PLZ" pflicht {...stamm("plz")} />
              <Feld label="Ort" pflicht {...stamm("ort")} />
            </Abschnitt>
            <Abschnitt titel="Steuer und Bank">
              <Feld label="Steuernummer" hinweis="Steuernummer oder USt-IdNr. ist Pflicht." {...stamm("steuernummer")} />
              <Feld label="USt-IdNr." {...stamm("ustIdNr")} />
              <Feld label="IBAN" pflicht klasse="breit" {...stamm("iban")} />
              <Feld label="BIC" {...stamm("bic")} />
              <Feld label="Bank" {...stamm("bank")} />
              <Feld label="Zahlungsziel in Tagen" {...stamm("zahlungszielTage")} eingabe={{ inputMode: "numeric" }} />
            </Abschnitt>
            <Abschnitt titel="Kontakt">
              <Feld label="Ansprechperson" {...stamm("ansprechpartner")} />
              <Feld label="E-Mail" {...stamm("email")} eingabe={{ type: "email" }} />
              <Feld label="Telefon" {...stamm("telefon")} eingabe={{ type: "tel" }} />
              <Feld label="Webseite" {...stamm("webseite")} />
            </Abschnitt>
          </details>

          <Abschnitt titel="Rechnung">
            <Feld label="Rechnungsnummer" pflicht {...kopf("nummer")} />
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
          <p class="hinweis">Ohne Umsatzsteuer nach § 19 UStG. Der Hinweis steht automatisch auf der Rechnung.</p>
          <button type="button" class="haupt" disabled={arbeitet} onClick={herunterladen}>Rechnung herunterladen</button>
          <button type="button" disabled={arbeitet} onClick={() => erzeuge(setVorschau)}>Vorschau</button>
          <button type="button" onClick={neueRechnung}>Neue Rechnung</button>
          <p role="status" class={zeigeFehler && fehler.length ? "fehler" : "hinweis"}>{arbeitet ? "Wird erzeugt …" : meldung}</p>
          {!gespeichert && <p class="fehler">Dieser Browser speichert nichts. Deine Eingaben gehen beim Schließen verloren.</p>}
        </aside>
      </form>

      <dialog ref={dialog} aria-label="Vorschau der Rechnung" onClose={() => setVorschau(undefined)}>
        {vorschau && (
          <>
            <div class="dialogkopf">
              <strong>{vorschau.name}</strong>
              <button type="button" class="haupt" onClick={() => ladeHerunter(vorschau)}>Herunterladen</button>
              <button type="button" onClick={() => dialog.current?.close()}>Schließen</button>
            </div>
            <iframe src={vorschau.url} title="Vorschau der Rechnung" />
          </>
        )}
      </dialog>
    </>
  );
}
