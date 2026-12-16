import { PDFDocument, rgb, type PDFFont, type PDFPage } from "@cantoo/pdf-lib";
import fontkit from "@cantoo/fontkit";
import { girocodeInhalt, girocodeRaster } from "./girocode.ts";
import { istStorno, istXRechnung, HINWEIS_KLEINUNTERNEHMER, type Rechnung } from "./modell.ts";
import { formatBezug, formatDatum, formatEuro, formatLeistung, formatMenge, gesamtbetrag, positionsbetrag } from "./berechnung.ts";

export interface Schriften {
  normal: Uint8Array;
  fett: Uint8Array;
}

const MM = 72 / 25.4;
const BREITE = 210 * MM;
const HOEHE = 297 * MM;
const LINKS = 25 * MM;
const RECHTS = BREITE - 20 * MM;
const UNTEN = 36 * MM;
const SCHWARZ = rgb(0.1, 0.1, 0.12);
const GRAU = rgb(0.4, 0.42, 0.45);
const LINIE = rgb(0.78, 0.8, 0.82);

export class ZeichenFehlt extends Error {
  constructor(zeichen: string[]) {
    super(`Diese Zeichen kann die Rechnungsschrift nicht darstellen: ${zeichen.join(" ")}`);
    this.name = "ZeichenFehlt";
  }
}

interface Stil {
  groesse?: number;
  fett?: boolean;
  farbe?: ReturnType<typeof rgb>;
  rechts?: boolean;
}

class Blatt {
  seite!: PDFPage;
  y = 0;
  private readonly zeichenvorrat: Set<number>;
  private readonly fehlend = new Set<string>();
  private readonly pdf: PDFDocument;
  private readonly normal: PDFFont;
  private readonly fett: PDFFont;

  constructor(pdf: PDFDocument, normal: PDFFont, fett: PDFFont) {
    this.pdf = pdf;
    this.normal = normal;
    this.fett = fett;
    const vorratFett = new Set(fett.getCharacterSet());
    this.zeichenvorrat = new Set(normal.getCharacterSet().filter((c) => vorratFett.has(c)));
    this.neueSeite();
  }

  neueSeite(): void {
    this.seite = this.pdf.addPage([BREITE, HOEHE]);
    this.y = HOEHE - 20 * MM;
  }

  schrift(stil: Stil): PDFFont {
    return stil.fett ? this.fett : this.normal;
  }

  text(t: string, x: number, y: number, stil: Stil = {}): void {
    for (const z of t) if (!this.zeichenvorrat.has(z.codePointAt(0)!)) this.fehlend.add(z);
    const font = this.schrift(stil);
    const size = stil.groesse ?? 10;
    const links = stil.rechts ? x - font.widthOfTextAtSize(t, size) : x;
    this.seite.drawText(t, { x: links, y, size, font, color: stil.farbe ?? SCHWARZ });
  }

  linie(y: number, farbe = LINIE): void {
    this.seite.drawLine({ start: { x: LINKS, y }, end: { x: RECHTS, y }, thickness: 0.6, color: farbe });
  }

  /** Bricht Text an Wortgrenzen um; überlange Wörter werden getrennt. */
  umbruch(t: string, breite: number, stil: Stil = {}): string[] {
    const font = this.schrift(stil);
    const size = stil.groesse ?? 10;
    const passt = (s: string) => font.widthOfTextAtSize(s, size) <= breite;
    return t.trim().split(/\r?\n/).flatMap((absatz) => {
      const zeilen: string[] = [];
      let zeile = "";
      for (let wort of absatz.split(/\s+/)) {
        if (zeile && passt(`${zeile} ${wort}`)) {
          zeile += ` ${wort}`;
          continue;
        }
        if (zeile) zeilen.push(zeile);
        while (!passt(wort)) {
          let n = wort.length - 1;
          while (n > 1 && !passt(wort.slice(0, n))) n--;
          zeilen.push(wort.slice(0, n));
          wort = wort.slice(n);
        }
        zeile = wort;
      }
      return [...zeilen, zeile];
    });
  }

  absatz(t: string, stil: Stil = {}): void {
    const abstand = (stil.groesse ?? 10) * 1.4;
    for (const zeile of this.umbruch(t, RECHTS - LINKS, stil)) {
      this.platz(abstand);
      this.text(zeile, LINKS, this.y, stil);
      this.y -= abstand;
    }
  }

  /** Zeichnet einen QR-Code als eine einzige Vektorfläche, damit zwischen den Punkten keine Haarlinien entstehen. */
  qrCode(raster: boolean[][], x: number, oben: number, kante: number): void {
    const punkt = kante / raster.length;
    const pfad = raster
      .flatMap((zeile, j) => zeile.map((dunkel, i) => (dunkel ? `M${i} ${j}h1v1h-1z` : "")))
      .join("");
    this.seite.drawSvgPath(pfad, { x, y: oben, scale: punkt, color: rgb(0, 0, 0), borderWidth: 0 });
  }

  /** Beginnt eine neue Seite, wenn die Höhe nicht mehr passt. */
  platz(hoehe: number): boolean {
    if (this.y - hoehe >= UNTEN) return false;
    this.neueSeite();
    return true;
  }

  pruefeZeichen(): void {
    if (this.fehlend.size) throw new ZeichenFehlt([...this.fehlend]);
  }
}

const SPALTE = { nr: LINKS, text: LINKS + 9 * MM, menge: RECHTS - 58 * MM, preis: RECHTS - 27 * MM, betrag: RECHTS };

function tabellenkopf(b: Blatt): void {
  const stil = { groesse: 9, fett: true, farbe: GRAU };
  b.text("Pos.", SPALTE.nr, b.y, stil);
  b.text("Leistung", SPALTE.text, b.y, stil);
  b.text("Menge", SPALTE.menge, b.y, { ...stil, rechts: true });
  b.text("Einzelpreis", SPALTE.preis, b.y, { ...stil, rechts: true });
  b.text("Betrag", SPALTE.betrag, b.y, { ...stil, rechts: true });
  b.linie(b.y - 6, GRAU);
  b.y -= 20;
}

/** Zeichnet den lesbaren Teil der Rechnung. */
export async function zeichneRechnung(r: Rechnung, schriften: Schriften): Promise<PDFDocument> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const b = new Blatt(
    pdf,
    await pdf.embedFont(schriften.normal, { subset: true }),
    await pdf.embedFont(schriften.fett, { subset: true }),
  );
  const { verkaeufer: v, kunde: k } = r;
  const iban = v.iban.replace(/\s/g, "").toUpperCase().replace(/(.{4})(?=.)/g, "$1 ");
  const rahmen = r.rahmen ?? {};
  const ortszeile = (a: { plz: string; ort: string; land: string }) =>
    `${a.plz} ${a.ort}${a.land === "DE" ? "" : ` (${a.land})`}`;

  // Absender
  b.text(v.name, LINKS, b.y, { groesse: 15, fett: true });
  b.y -= 15;
  b.text([v.email, v.telefon, v.webseite].filter(Boolean).join("  ·  "), LINKS, b.y, { groesse: 9, farbe: GRAU });

  // Anschriftfeld in Anlehnung an DIN 5008 (Fensterumschlag)
  let y = HOEHE - 50 * MM;
  b.text(`${v.name} · ${v.strasse} · ${ortszeile(v)}`, LINKS, y, { groesse: 7, farbe: GRAU });
  y -= 16;
  for (const zeile of [k.name, k.ansprechpartner, k.strasse, ortszeile(k)]) {
    if (!zeile) continue;
    for (const teil of b.umbruch(zeile, 80 * MM)) {
      b.text(teil, LINKS, y);
      y -= 14;
    }
  }

  // Eckdaten
  let yRechts = HOEHE - 50 * MM;
  for (const [name, wert] of [
    ["Rechnungsnummer", r.nummer],
    ["Rechnungsdatum", formatDatum(r.datum)],
    [r.leistungBis && r.leistungBis !== r.leistungVon ? "Leistungszeitraum" : "Leistungsdatum", formatLeistung(r)],
    ["Kundennummer", k.kundennummer],
    ["Ihre Bestellung", rahmen.bestellnummer],
    ["Angebot", rahmen.angebotsnummer],
    ["Lieferantennummer", k.lieferantennummer],
    ["Leitweg-ID", k.leitwegId],
    ["USt-IdNr. Kunde", k.ustIdNr],
  ] as const) {
    if (!wert) continue;
    b.text(name, RECHTS - 70 * MM, yRechts, { groesse: 9, farbe: GRAU });
    for (const teil of b.umbruch(wert, 42 * MM, { groesse: 9 })) {
      b.text(teil, RECHTS, yRechts, { groesse: 9, rechts: true });
      yRechts -= 14;
    }
  }

  b.y = Math.min(y, yRechts, HOEHE - 92 * MM) - 8;
  const beleg = `${istStorno(r) ? "Stornorechnung" : "Rechnung"} ${r.nummer}`;
  b.absatz(beleg, { groesse: 16, fett: true });
  b.y -= 2;
  if (r.bezug) {
    b.absatz(formatBezug(r.bezug));
    b.y -= 6;
  }
  if (rahmen.titel) b.absatz(rahmen.titel, { groesse: 11, fett: true });
  if (rahmen.ort) b.absatz(`Ort: ${rahmen.ort}`, { farbe: GRAU });
  b.y -= 14;

  // Positionen
  tabellenkopf(b);
  r.positionen.forEach((p, i) => {
    const breite = SPALTE.menge - 32 * MM - SPALTE.text;
    const zeilen: [string, Stil][] = [
      ...b.umbruch(p.bezeichnung, breite).map((t): [string, Stil] => [t, {}]),
      ...(p.beschreibung
        ? b.umbruch(p.beschreibung, breite, { groesse: 8.5 }).map((t): [string, Stil] => [t, { groesse: 8.5, farbe: GRAU }])
        : []),
    ];
    // Kurze Positionen bleiben zusammen, sehr lange dürfen umbrechen.
    if (b.platz(Math.min(zeilen.length * 13 + 10, 200))) tabellenkopf(b);
    b.text(String(i + 1), SPALTE.nr, b.y);
    b.text(formatMenge(p), SPALTE.menge, b.y, { rechts: true });
    b.text(formatEuro(p.einzelpreisCent), SPALTE.preis, b.y, { rechts: true });
    b.text(formatEuro(positionsbetrag(p)), SPALTE.betrag, b.y, { rechts: true });
    for (const [t, stil] of zeilen) {
      if (b.platz(13)) tabellenkopf(b);
      b.text(t, SPALTE.text, b.y, stil);
      b.y -= 13;
    }
    b.linie(b.y + 5);
    b.y -= 9;
  });

  // Summe, Steuerhinweis und Zahlung bleiben zusammen
  const girocode = girocodeInhalt(r);
  b.platz(girocode ? 225 : 125);
  b.y -= 6;
  b.text("Gesamtbetrag", SPALTE.preis, b.y, { groesse: 12, fett: true, rechts: true });
  b.text(formatEuro(gesamtbetrag(r)), SPALTE.betrag, b.y, { groesse: 12, fett: true, rechts: true });
  b.y -= 28;
  b.absatz(HINWEIS_KLEINUNTERNEHMER);
  if (gesamtbetrag(r) > 0) {
    b.y -= 8;
    b.absatz(`Bitte überweisen Sie den Betrag bis zum ${formatDatum(r.faelligAm)} auf dieses Konto:`);
    b.y -= 8;
    const kante = 30 * MM;
    const oben = b.y + 8;
    if (girocode) b.qrCode(girocodeRaster(girocode), LINKS, oben, kante);
    // Rechts vom Code bleibt der vorgeschriebene helle Rand von vier Punkten frei.
    const x = girocode ? LINKS + kante + 7 * MM : LINKS;
    for (const [name, wert] of [
      ["Empfänger", v.name],
      ["IBAN", iban],
      ["BIC", v.bic],
      ["Betrag", formatEuro(gesamtbetrag(r))],
      ["Verwendungszweck", r.nummer],
    ] as const) {
      if (!wert) continue;
      b.text(name, x, b.y, { groesse: 9, farbe: GRAU });
      for (const teil of b.umbruch(wert, RECHTS - x - 34 * MM)) {
        b.text(teil, x + 34 * MM, b.y);
        b.y -= 14;
      }
    }
    if (girocode) {
      const unten = Math.min(b.y, oben - kante + 1);
      b.text("GiroCode: mit der Banking-App scannen", x, unten, { groesse: 8, farbe: GRAU });
      b.y = unten - 15;
    }
  }
  if (istXRechnung(r)) {
    b.y -= 6;
    b.absatz("Lesbare Ansicht einer XRechnung. Maßgeblich ist die XML-Datei.", { farbe: GRAU });
  }
  if (rahmen.freitext) {
    b.y -= 8;
    b.absatz(rahmen.freitext);
  }

  // Fußzeile auf jeder Seite
  const spalten = [
    [v.name, v.strasse, ortszeile(v)],
    [v.bank, `IBAN ${iban}`, v.bic && `BIC ${v.bic}`],
    [v.steuernummer && `Steuernummer ${v.steuernummer}`, v.ustIdNr && `USt-IdNr. ${v.ustIdNr}`],
  ];
  const seiten = pdf.getPages();
  seiten.forEach((seite, i) => {
    b.seite = seite;
    b.linie(28 * MM);
    spalten.forEach((spalte, s) => {
      let yf = 28 * MM - 13;
      for (const zeile of spalte) {
        if (!zeile) continue;
        for (const teil of b.umbruch(zeile, 53 * MM, { groesse: 8 })) {
          b.text(teil, LINKS + s * 57 * MM, yf, { groesse: 8, farbe: GRAU });
          yf -= 11;
        }
      }
    });
    b.text(`${beleg} · Seite ${i + 1} von ${seiten.length}`, RECHTS, 8 * MM, { groesse: 8, farbe: GRAU, rechts: true });
  });

  b.pruefeZeichen();
  return pdf;
}
