import type { Stammdaten } from "./entwurf.ts";
import { Abschnitt, Feld } from "./Feld.tsx";

interface Props {
  stammdaten: Stammdaten;
  setze: (aendere: (s: Stammdaten) => Stammdaten) => void;
  fehlerZu: (feld: string) => string | undefined;
  offen: boolean;
  setOffen: (offen: boolean) => void;
}

export function MeineDaten({ stammdaten, setze, fehlerZu, offen, setOffen }: Props) {
  const feld = (k: keyof Stammdaten) => ({
    wert: stammdaten[k],
    setze: (w: string) => setze((s) => ({ ...s, [k]: w })),
    fehler: fehlerZu(`verkaeufer.${k}`),
  });
  return (
    <details open={offen} onToggle={(e) => setOffen(e.currentTarget.open)}>
      <summary>
        Meine Daten <span>{stammdaten.name || "noch nicht ausgefüllt"}</span>
      </summary>
      <Abschnitt titel="Name und Anschrift">
        <Feld label="Name oder Firma" pflicht klasse="breit" {...feld("name")} />
        <Feld label="Straße und Hausnummer" pflicht klasse="breit" {...feld("strasse")} />
        <Feld label="PLZ" pflicht {...feld("plz")} />
        <Feld label="Ort" pflicht {...feld("ort")} />
      </Abschnitt>
      <Abschnitt titel="Steuer und Bank">
        <Feld label="Steuernummer" hinweis="Steuernummer oder USt-IdNr. ist Pflicht." {...feld("steuernummer")} />
        <Feld label="USt-IdNr." {...feld("ustIdNr")} />
        <Feld label="IBAN" pflicht klasse="breit" {...feld("iban")} />
        <Feld label="BIC" {...feld("bic")} />
        <Feld label="Bank" {...feld("bank")} />
        <Feld label="Zahlungsziel in Tagen" {...feld("zahlungszielTage")} eingabe={{ inputMode: "numeric" }} />
      </Abschnitt>
      <Abschnitt titel="Kontakt">
        <Feld label="Ansprechperson" {...feld("ansprechpartner")} />
        <Feld label="E-Mail" {...feld("email")} eingabe={{ type: "email" }} />
        <Feld label="Telefon" {...feld("telefon")} eingabe={{ type: "tel" }} />
        <Feld label="Webseite" {...feld("webseite")} />
      </Abschnitt>
    </details>
  );
}
