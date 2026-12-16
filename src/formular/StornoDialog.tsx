import { useEffect, useRef, useState } from "preact/hooks";
import { formatDatum, formatEuro, gesamtbetrag } from "../kern/berechnung.ts";
import { storniere, type Rechnung } from "../kern/modell.ts";
import { pruefeRechnung } from "../kern/pruefung.ts";
import { heutigesDatum } from "./entwurf.ts";
import { Feld } from "./Feld.tsx";
import { kurzeMeldung } from "./meldung.ts";
import { erzeugeDatei, ladeEinmaligHerunter } from "./pdf.ts";

interface Props {
  original: Rechnung;
  vorschlag: string;
  bestaetigeNummern: (neue: Rechnung[]) => boolean;
  erledigt: (storno: Rechnung) => void;
  schliesse: () => void;
}

export function StornoDialog({ original, vorschlag, bestaetigeNummern, erledigt, schliesse }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [nummer, setNummer] = useState(vorschlag);
  const [datum, setDatum] = useState(heutigesDatum());
  const [grund, setGrund] = useState("");
  const [zeigeFehler, setZeigeFehler] = useState(false);
  const [arbeitet, setArbeitet] = useState(false);
  const [meldung, setMeldung] = useState("");
  useEffect(() => dialog.current?.showModal(), []);

  const storno = storniere(original, { nummer, datum, grund });
  const fehler = pruefeRechnung(storno);
  const zu = (feld: string) => (zeigeFehler ? kurzeMeldung(fehler, feld) : undefined);
  const uebrige = fehler.filter((f) => f.feld !== "nummer" && f.feld !== "datum" && f.feld !== "faelligAm");

  async function erzeuge() {
    setZeigeFehler(true);
    if (fehler.length || !bestaetigeNummern([storno])) return;
    setArbeitet(true);
    setMeldung("");
    try {
      ladeEinmaligHerunter(await erzeugeDatei(storno));
      erledigt(storno);
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : String(e));
      setArbeitet(false);
    }
  }

  return (
    <dialog ref={dialog} class="schmal" aria-labelledby="storno-titel" onClose={schliesse}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void erzeuge(); }}>
        <h2 id="storno-titel">Rechnung {original.nummer} stornieren</h2>
        <p>
          Vom {formatDatum(original.datum)} an {original.kunde.name} über {formatEuro(gesamtbetrag(original))}. Es entsteht eine Stornorechnung mit
          eigener Nummer, die den ganzen Betrag aufhebt. Schicke sie dem Kunden und bewahre beide Rechnungen auf.
        </p>
        <div class="raster">
          <Feld label="Nummer der Stornorechnung" pflicht wert={nummer} setze={setNummer} fehler={zu("nummer")} />
          <Feld label="Datum" pflicht wert={datum} setze={setDatum} fehler={zu("datum")} eingabe={{ type: "date" }} />
          <Feld label="Grund" klasse="breit" wert={grund} setze={setGrund} hinweis="Freiwillig, erscheint auf der Stornorechnung" />
        </div>
        {zeigeFehler && uebrige.length > 0 && (
          <ul class="fehlerliste">{uebrige.map((f) => <li key={f.feld}>{f.meldung}</li>)}</ul>
        )}
        <div class="knopfzeile">
          <button type="submit" class="haupt" disabled={arbeitet}>Stornorechnung herunterladen</button>
          <button type="button" onClick={() => dialog.current?.close()}>Abbrechen</button>
        </div>
        <p role="alert" class="fehler">{meldung}</p>
      </form>
    </dialog>
  );
}
