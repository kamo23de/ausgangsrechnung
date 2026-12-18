import { EINHEITEN, istStorno, storniere, type Bezug, type Einheit, type Rechnung } from "../kern/modell.ts";
import { istLeitwegId, pruefeRechnung } from "../kern/pruefung.ts";
import { leererEntwurf, zuRechnung, type Entwurf, type Stammdaten } from "../formular/entwurf.ts";
import { ohneId, type GespeicherterKunde } from "../formular/kunden.ts";
import { findeEintrag, findeFolge, type Eintrag } from "../formular/verzeichnis.ts";
import { LAENDER } from "../formular/laender.ts";
import {
  ANGABEN_ICH, BEISPIEL_NUMMER, BLATT_ICH, BLATT_KUNDEN, BLATT_POSITIONEN, BLATT_RECHNUNGEN,
  SPALTEN_KUNDEN, SPALTEN_POSITIONEN, SPALTEN_RECHNUNGEN, type Spalte,
} from "./spalten.ts";

export type Zellwert = string | number | boolean | Date | null | undefined;
export interface Blatt {
  sheet: string;
  data: Zellwert[][];
}

export interface Importfehler {
  /** Fundstelle, z. B. "Positionen, Zeile 7" */
  ort: string;
  meldung: string;
}

export interface ImportierteRechnung {
  zeile: number;
  rechnung: Rechnung;
  fehler: Importfehler[];
}

export interface Importergebnis {
  rechnungen: ImportierteRechnung[];
  /** Fehler, die keiner Rechnung zuzuordnen sind */
  allgemein: Importfehler[];
  /** Kein Fehler, aber vermutlich ein Versehen, z. B. unbekannte Spalten */
  hinweise: string[];
}

const normiere = (s: string) => s.toLowerCase().replace(/[*\s.-]/g, "");

/** Zellinhalt als Text in der Schreibweise, die auch das Formular versteht (Dezimalkomma, ISO-Datum). */
function alsText(wert: Zellwert): string {
  if (wert === null || wert === undefined) return "";
  if (wert instanceof Date) return wert.toISOString().slice(0, 10);
  // Excel speichert z. B. 0,1 + 0,2 als 0,30000000000000004
  if (typeof wert === "number") return String(Number(wert.toFixed(6))).replace(".", ",");
  return String(wert).trim();
}

/** Nimmt echte Datumszellen und als Text geschriebene Daten wie "16.3.2026". Unlesbares bleibt stehen und fällt in der Prüfung auf. */
function alsDatum(wert: Zellwert): string {
  const text = alsText(wert);
  const teile = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
  return teile ? `${teile[3]}-${teile[2]!.padStart(2, "0")}-${teile[1]!.padStart(2, "0")}` : text;
}

const WEITERE_EINHEITEN: Record<string, Einheit> = {
  stk: "Stück", stücke: "Stück", pauschal: "Pauschale", pauschalen: "Pauschale", stunden: "Stunde", std: "Stunde", h: "Stunde",
  tage: "Tag", monate: "Monat", km: "Kilometer",
};
function alsEinheit(wert: Zellwert): Einheit {
  const text = alsText(wert);
  const gleich = Object.keys(EINHEITEN).find((e) => normiere(e) === normiere(text));
  return (gleich ?? WEITERE_EINHEITEN[normiere(text)] ?? text) as Einheit;
}

function alsLand(wert: Zellwert): string {
  const text = alsText(wert);
  if (!text) return "DE";
  return LAENDER.find(([code, name]) => normiere(name) === normiere(text) || code === text.toUpperCase())?.[0] ?? text;
}

type Zeile<S> = { nr: number; werte: Record<keyof S, Zellwert> };

/** Liest ein Blatt anhand seiner Überschriften. Leere Zeilen und Beispielzeilen entfallen. */
function liesBlatt<S extends Record<string, Spalte>>(
  blaetter: Blatt[], name: string, spalten: S, ergebnis: Importergebnis,
): Zeile<S>[] | undefined {
  const blatt = blaetter.find((b) => normiere(b.sheet) === normiere(name));
  if (!blatt) {
    ergebnis.allgemein.push({ ort: "Datei", meldung: `Das Blatt „${name}“ fehlt. Bitte die aktuelle Vorlage verwenden.` });
    return undefined;
  }
  const schluessel = Object.keys(spalten)[0]!;
  const kopf = blatt.data.slice(0, 10).findIndex((z) => z.some((w) => normiere(alsText(w)) === normiere(spalten[schluessel]!.titel)));
  if (kopf < 0) {
    ergebnis.allgemein.push({ ort: name, meldung: `Die Überschrift „${spalten[schluessel]!.titel}“ fehlt.` });
    return undefined;
  }
  const titel = blatt.data[kopf]!.map((w) => normiere(alsText(w)));
  const index = Object.entries(spalten).map(([k, s]) => [k, titel.indexOf(normiere(s.titel))] as const);

  const fehlend = index.filter(([k, i]) => i < 0 && spalten[k]!.pflicht).map(([k]) => `„${spalten[k]!.titel}“`);
  if (fehlend.length) {
    ergebnis.allgemein.push({ ort: name, meldung: `Diese Spalten fehlen: ${fehlend.join(", ")}.` });
    return undefined;
  }
  const bekannt = new Set(Object.values(spalten).map((s) => normiere(s.titel)));
  const fremd = blatt.data[kopf]!.map(alsText).filter((t) => t && !bekannt.has(normiere(t)));
  if (fremd.length) ergebnis.hinweise.push(`Blatt „${name}“: Diese Spalten kennt der Import nicht: ${fremd.map((f) => `„${f}“`).join(", ")}.`);

  // Formelspalten zählen nicht als Inhalt, sonst wären vorbereitete leere Zeilen nicht leer.
  const inhalt = index.filter(([k, i]) => i >= 0 && spalten[k]!.art !== "formel");
  return blatt.data
    .map((z, i) => ({ nr: i + 1, werte: Object.fromEntries(inhalt.map(([k, s]) => [k, z[s]])) as Zeile<S>["werte"] }))
    .slice(kopf + 1)
    .filter(({ werte }) => Object.values(werte).some((w) => alsText(w as Zellwert) !== ""))
    .filter(({ werte }) => alsText(werte[schluessel]).toUpperCase() !== BEISPIEL_NUMMER);
}

/** Liest eine Zeile des Kundenblatts. */
function alsKunde(w: Zeile<typeof SPALTEN_KUNDEN>["werte"]): Entwurf["kunde"] {
  const kunde = {
    kundennummer: alsText(w.kundennummer), name: alsText(w.name), ansprechpartner: alsText(w.ansprechpartner), strasse: alsText(w.strasse),
    plz: alsText(w.plz), ort: alsText(w.ort), land: alsLand(w.land), email: alsText(w.email), ustIdNr: alsText(w.ustIdNr), leitwegId: alsText(w.leitwegId),
    lieferantennummer: alsText(w.lieferantennummer),
  };
  // Als Zahl gespeicherte PLZ verlieren die führende Null.
  return typeof w.plz === "number" && kunde.land === "DE" ? { ...kunde, plz: kunde.plz.padStart(5, "0") } : kunde;
}

/** Setzt aus den drei Blättern vollständige Rechnungen zusammen und prüft jede. */
export function liesRechnungen(
  blaetter: Blatt[], stammdaten: Stammdaten, kundenliste: GespeicherterKunde[] = [], verzeichnis: Eintrag[] = [],
): Importergebnis {
  const ergebnis: Importergebnis = { rechnungen: [], allgemein: [], hinweise: [] };
  const kundenzeilen = liesBlatt(blaetter, BLATT_KUNDEN, SPALTEN_KUNDEN, ergebnis);
  const kopfzeilen = liesBlatt(blaetter, BLATT_RECHNUNGEN, SPALTEN_RECHNUNGEN, ergebnis);
  const positionszeilen = liesBlatt(blaetter, BLATT_POSITIONEN, SPALTEN_POSITIONEN, ergebnis);
  if (!kundenzeilen || !kopfzeilen || !positionszeilen) return ergebnis;

  const ortR = (nr: number) => `${BLATT_RECHNUNGEN}, Zeile ${nr}`;
  const ortP = (nr: number) => `${BLATT_POSITIONEN}, Zeile ${nr}`;
  const anzahl = Map.groupBy(kopfzeilen, (z) => alsText(z.werte.nummer));
  const positionen = Map.groupBy(positionszeilen, (z) => alsText(z.werte.nummer));
  // Das Kundenblatt geht vor; fehlt die Nummer dort, hilft die auf der Webseite gespeicherte Kundenliste.
  const vergleichbar = (kundennummer: string) => kundennummer.trim().toLowerCase();
  const imBlatt = Map.groupBy(kundenzeilen, (z) => vergleichbar(alsText(z.werte.kundennummer)));
  const gespeichert = new Map(kundenliste.map((k) => [vergleichbar(k.kundennummer), ohneId(k)]));
  const ohneLeitweg = new Set<string>();

  /** Fehler, die jede Zeile im Blatt „Rechnungen“ haben kann */
  function nummernfehler(nr: number, wert: Zellwert): Importfehler[] {
    const nummer = alsText(wert);
    const fehler: Importfehler[] = [];
    if (wert instanceof Date)
      fehler.push({ ort: ortR(nr), meldung: "Excel hat die Rechnungsnummer in ein Datum umgewandelt. Bitte die Zelle als Text formatieren und neu eingeben." });
    const doppelt = nummer ? anzahl.get(nummer)!.filter((z) => z.nr !== nr) : [];
    if (doppelt.length)
      fehler.push({ ort: ortR(nr), meldung: `Rechnungsnummer „${nummer}“ kommt mehrfach vor (auch in Zeile ${doppelt.map((z) => z.nr).join(", ")}).` });
    return fehler;
  }
  const stornozeilen = kopfzeilen.filter((z) => alsText(z.werte.stornoZu));
  const stornosZu = Map.groupBy(stornozeilen, (z) => alsText(z.werte.stornoZu));

  /** Bezug einer korrigierten Rechnung auf die stornierte, die sie ersetzt */
  function liesErsetzt(nr: number, nummer: string, fehler: Importfehler[]): Bezug | undefined {
    if (!nummer) return undefined;
    const datum = findeEintrag(verzeichnis, nummer)?.datum ?? alsDatum(anzahl.get(nummer)?.[0]?.werte.datum);
    if (!datum) fehler.push({ ort: ortR(nr), meldung: `Die ersetzte Rechnung „${nummer}“ ist nicht bekannt.` });
    else if (!stornosZu.has(nummer) && !findeFolge(verzeichnis, nummer, "storno"))
      fehler.push({ ort: ortR(nr), meldung: `Die ersetzte Rechnung „${nummer}“ ist noch nicht storniert.` });
    return { art: "korrektur", nummer, datum };
  }

  for (const { nr, werte: w } of kopfzeilen) {
    if (alsText(w.stornoZu)) continue;
    const nummer = alsText(w.nummer);
    const fehler = nummernfehler(nr, w.nummer);
    const eigene = nummer ? (positionen.get(nummer) ?? []) : [];

    const kundennummer = alsText(w.kundennummer);
    const zeilen = kundennummer ? (imBlatt.get(vergleichbar(kundennummer)) ?? []) : [];
    const kunde = zeilen[0] ? alsKunde(zeilen[0].werte) : kundennummer ? gespeichert.get(vergleichbar(kundennummer)) : undefined;
    const ortK = zeilen[0] ? `${BLATT_KUNDEN}, Zeile ${zeilen[0].nr}` : "Gespeicherte Kundenliste";
    if (!kunde)
      fehler.push({ ort: ortR(nr), meldung: kundennummer ? `Die Kundennummer „${kundennummer}“ steht nicht im Blatt „${BLATT_KUNDEN}“.` : "Kundennummer fehlt." });
    if (zeilen.length > 1)
      fehler.push({ ort: ortK, meldung: `Kundennummer „${kundennummer}“ kommt mehrfach vor (auch in Zeile ${zeilen.slice(1).map((z) => z.nr).join(", ")}).` });
    if (kunde?.leitwegId && istLeitwegId(kunde.leitwegId) === undefined) ohneLeitweg.add(`${ortK}: „${kunde.leitwegId}“`);

    const rechnung = zuRechnung(
      {
        ...leererEntwurf(),
        nummer, datum: alsDatum(w.datum), leistungVon: alsDatum(w.leistungVon), leistungBis: alsDatum(w.leistungBis), faelligAm: alsDatum(w.faelligAm),
        kunde: kunde ?? leererEntwurf().kunde,
        rahmen: {
          titel: alsText(w.titel), ort: alsText(w.leistungsort), angebotsnummer: alsText(w.angebotsnummer),
          bestellnummer: alsText(w.bestellnummer), freitext: alsText(w.freitext),
        },
        positionen: eigene.map(({ nr: id, werte: p }) => ({
          id: String(id), bezeichnung: alsText(p.bezeichnung), beschreibung: alsText(p.beschreibung),
          menge: alsText(p.menge), einheit: alsEinheit(p.einheit), preis: alsText(p.preis),
        })),
      },
      stammdaten,
    );

    const bezug = liesErsetzt(nr, alsText(w.ersetzt), fehler);
    if (bezug) rechnung.bezug = bezug;

    for (const f of pruefeRechnung(rechnung)) {
      // Eigene Daten kommen von der Webseite und werden dort geprüft.
      if (f.feld.startsWith("verkaeufer.")) continue;
      // Ein unbekannter Bezug ist oben schon verständlicher gemeldet.
      if (f.feld.startsWith("bezug.")) continue;
      const amKunden = f.feld.startsWith("kunde.");
      if (amKunden && !kunde) continue;
      const position = /^positionen\[(\d+)\]/.exec(f.feld);
      fehler.push({
        ort: position ? ortP(eigene[Number(position[1])]!.nr) : amKunden ? ortK : ortR(nr),
        meldung: f.feld === "positionen" && !eigene.length
          ? `Im Blatt „${BLATT_POSITIONEN}“ gibt es keine Zeile zu dieser Rechnung.`
          : f.meldung.replace(/^(Position \d+|Kunde): /, ""),
      });
    }
    ergebnis.rechnungen.push({ zeile: nr, rechnung, fehler });
  }

  // Stornos zuletzt, weil sie die ursprüngliche Rechnung brauchen
  const { verkaeufer } = zuRechnung(leererEntwurf(), stammdaten);
  const ausDatei = new Map(ergebnis.rechnungen.map((r) => [r.rechnung.nummer, r]));
  for (const { nr, werte: w } of stornozeilen) {
    const fehler = nummernfehler(nr, w.nummer);
    const melde = (meldung: string) => fehler.push({ ort: ortR(nr), meldung });
    const nummer = alsText(w.nummer);
    const zu = alsText(w.stornoZu);
    const angaben = { nummer, datum: alsDatum(w.datum), grund: alsText(w.freitext) };
    // Maßgeblich ist, was tatsächlich erzeugt wurde. Die Zeile in der Datei kann sich seitdem geändert haben.
    const erzeugt = findeEintrag(verzeichnis, zu)?.rechnung;
    const original: Rechnung | undefined = erzeugt ? { ...erzeugt, verkaeufer } : ausDatei.get(zu)?.rechnung;

    if (stornosZu.get(zu)!.length > 1) melde(`Rechnung „${zu}“ wird mehrfach storniert.`);
    const frueher = findeFolge(verzeichnis, zu, "storno");
    if (frueher && frueher.nummer !== nummer) melde(`Rechnung „${zu}“ ist bereits durch ${frueher.nummer} storniert.`);
    if (alsText(w.ersetzt)) melde("„Storno zu“ und „Ersetzt Rechnung“ gehören in zwei getrennte Zeilen.");
    if (nummer && positionen.has(nummer)) melde(`Ein Storno braucht keine Zeilen im Blatt „${BLATT_POSITIONEN}“. Die Positionen kommen aus Rechnung ${zu}.`);

    let rechnung = zuRechnung({ ...leererEntwurf(), nummer, datum: angaben.datum, positionen: [] }, stammdaten);
    if (!original) {
      melde(stornozeilen.some((z) => alsText(z.werte.nummer) === zu) ? `„${zu}“ ist selbst ein Storno.` : `Die zu stornierende Rechnung „${zu}“ ist nicht bekannt.`);
    } else if (istStorno(original)) {
      melde(`„${zu}“ ist selbst ein Storno.`);
    } else if (!erzeugt && ausDatei.get(zu)!.fehler.length) {
      melde(`Die zu stornierende Rechnung „${zu}“ hat selbst Fehler.`);
    } else {
      rechnung = storniere(original, angaben);
      for (const f of pruefeRechnung(rechnung)) if (!f.feld.startsWith("verkaeufer.") && f.feld !== "faelligAm") melde(f.meldung);
    }
    ergebnis.rechnungen.push({ zeile: nr, rechnung, fehler });
  }
  ergebnis.rechnungen.sort((a, b) => a.zeile - b.zeile);

  for (const [nummer, zeilen] of positionen) {
    if (nummer && anzahl.has(nummer)) continue;
    for (const { nr } of zeilen)
      ergebnis.allgemein.push({
        ort: ortP(nr),
        meldung: nummer ? `Zur Rechnungsnummer „${nummer}“ gibt es keine Rechnung.` : "Rechnungsnummer fehlt.",
      });
  }
  for (const stelle of ohneLeitweg)
    ergebnis.hinweise.push(`${stelle} hat nicht den Aufbau einer Leitweg-ID und wird als Käuferreferenz übernommen.`);
  if (!kopfzeilen.length) ergebnis.allgemein.push({ ort: BLATT_RECHNUNGEN, meldung: "Die Datei enthält keine Rechnungen." });
  return ergebnis;
}

export interface EigeneDaten {
  /** Nur die ausgefüllten Angaben */
  daten: Partial<Stammdaten>;
  hinweise: string[];
}

/** Überschriften wie „Angabe“ und „Wert“ sind keine unbekannten Angaben. */
const KOPFWOERTER = new Set(["angabe", "angaben", "feld", "bezeichnung", "wert", "inhalt", "hinweis", "meinedaten", "ich"]);

/**
 * Liest das freiwillige Blatt „Ich“. Fehlt es oder ist es leer, gibt es undefined zurück und es gelten die Daten der Webseite.
 * Bezeichnung und Wert stehen nebeneinander, oder in einer Zeile stehen mehrere Bezeichnungen mit den Werten darunter.
 */
export function liesEigeneDaten(blaetter: Blatt[]): EigeneDaten | undefined {
  const blatt = blaetter.find((b) => normiere(b.sheet) === normiere(BLATT_ICH));
  if (!blatt) return undefined;
  const namen = new Map<string, keyof Stammdaten>();
  for (const [k, a] of Object.entries(ANGABEN_ICH)) for (const t of [a.titel, ...a.auch]) namen.set(normiere(t), k as keyof Stammdaten);
  const angabe = (w: Zellwert) => namen.get(normiere(alsText(w)));

  const roh = new Map<keyof Stammdaten, Zellwert>();
  const unbekannt: string[] = [];
  const doppelt = new Set<string>();
  const merke = (k: keyof Stammdaten, w: Zellwert) => {
    if (alsText(w) === "") return;
    if (roh.has(k) && alsText(roh.get(k)) !== alsText(w)) doppelt.add(ANGABEN_ICH[k].titel);
    else roh.set(k, w);
  };
  const treffer = blatt.data.map((zeile) => zeile.flatMap((w, s) => (angabe(w) ? [s] : [])));
  // Überschriftenzeile: mehrere Bezeichnungen und rechts daneben kein Wert
  const kopfzeile = (i: number) =>
    (treffer[i]?.length ?? 0) > 1 && treffer[i]!.every((s) => alsText(blatt.data[i]![s + 1]) === "" || angabe(blatt.data[i]![s + 1]));
  for (const [i, zeile] of blatt.data.entries()) {
    if (kopfzeile(i)) {
      for (const s of treffer[i]!) merke(angabe(zeile[s])!, blatt.data[i + 1]?.[s]);
      continue;
    }
    if (kopfzeile(i - 1)) continue;
    for (const s of treffer[i]!) merke(angabe(zeile[s])!, zeile[s + 1]);
    // Unbekannt ist ein Text in der ersten belegten Spalte mit einem Wert daneben
    const erste = zeile.findIndex((w) => alsText(w) !== "");
    const text = alsText(zeile[erste]);
    if (erste >= 0 && !treffer[i]!.length && typeof zeile[erste] === "string" && alsText(zeile[erste + 1]) !== "" && !KOPFWOERTER.has(normiere(text)))
      unbekannt.push(text);
  }
  if (!roh.size) return undefined;

  const daten: Partial<Stammdaten> = {};
  for (const [k, w] of roh) daten[k] = k === "land" ? alsLand(w) : alsText(w);
  // Als Zahl gespeicherte PLZ verlieren die führende Null.
  if (typeof roh.get("plz") === "number" && (daten.land ?? "DE") === "DE") daten.plz = daten.plz!.padStart(5, "0");
  if (daten.iban) daten.iban = daten.iban.replace(/\s+/g, " ").toUpperCase();

  const hinweise: string[] = [];
  if (doppelt.size) hinweise.push(`Blatt „${BLATT_ICH}“: Diese Angaben stehen mehrfach mit verschiedenen Werten, die erste gilt: ${[...doppelt].map((d) => `„${d}“`).join(", ")}.`);
  if (unbekannt.length) hinweise.push(`Blatt „${BLATT_ICH}“: Diese Angaben kennt der Import nicht: ${unbekannt.map((u) => `„${u}“`).join(", ")}.`);
  return { daten, hinweise };
}
