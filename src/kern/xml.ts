import { EINHEITEN, HINWEIS_KLEINUNTERNEHMER, istStorno, istXRechnung, type Anschrift, type Kunde, type Position, type Rechnung } from "./modell.ts";
import { centAlsDezimal, formatBezug, formatLeistung, gesamtbetrag, positionsbetrag } from "./berechnung.ts";

/**
 * Erzeugt das CII-XML im Profil EN 16931, für Behörden in der Ausprägung XRechnung 3.0. Die Reihenfolge der Elemente ist durch
 * das Schema vorgegeben. BT-/BG-Nummern verweisen auf die Felder der Norm.
 */

type Teil = string | false | undefined;

const maskiere = (s: string): string =>
  s
    // In XML 1.0 unzulässige Steuerzeichen entfernen
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Element mit Textinhalt; entfällt, wenn der Wert leer ist. */
function text(name: string, wert: string | undefined, attribute = ""): string {
  return wert?.trim() ? `<${name}${attribute}>${maskiere(wert.trim())}</${name}>` : "";
}

/** Element mit Kindern; entfällt, wenn keine Kinder vorhanden sind. */
function gruppe(name: string, ...kinder: Teil[]): string {
  const inhalt = kinder.filter(Boolean).join("");
  return inhalt ? `<${name}>${inhalt}</${name}>` : "";
}

const datum = (name: string, iso: string, typ: "udt" | "qdt" = "udt"): string =>
  `<${name}><${typ}:DateTimeString format="102">${iso.replaceAll("-", "")}</${typ}:DateTimeString></${name}>`;

const ohneLeerzeichen = (s: string | undefined) => s?.replace(/\s/g, "").toUpperCase();

const anschrift = (a: Anschrift) =>
  gruppe(
    "ram:PostalTradeAddress",
    text("ram:PostcodeCode", a.plz),
    text("ram:LineOne", a.strasse),
    text("ram:CityName", a.ort),
    text("ram:CountryID", a.land),
  );

const eAdresse = (email: string | undefined) =>
  gruppe("ram:URIUniversalCommunication", text("ram:URIID", email, ' schemeID="EM"'));

const steuerId = (wert: string | undefined, schema: "VA" | "FC") =>
  gruppe("ram:SpecifiedTaxRegistration", text("ram:ID", wert, ` schemeID="${schema}"`));

function kontakt(p: { ansprechpartner?: string; telefon?: string; email?: string }): string {
  return gruppe(
    "ram:DefinedTradeContact",
    text("ram:PersonName", p.ansprechpartner),
    gruppe("ram:TelephoneUniversalCommunication", text("ram:CompleteNumber", p.telefon)),
    gruppe("ram:EmailURIUniversalCommunication", text("ram:URIID", p.email)),
  );
}

function verkaeufer(r: Rechnung): string {
  const v = r.verkaeufer;
  return gruppe(
    "ram:SellerTradeParty",
    // BT-29: Die Nummer, die der Kunde vergeben hat. Ohne sie und ohne USt-IdNr. verlangt Regel BR-CO-26 eine andere Kennung.
    text("ram:ID", r.kunde.lieferantennummer) || (!v.ustIdNr?.trim() && text("ram:ID", v.steuernummer)),
    text("ram:Name", v.name),
    kontakt(v),
    anschrift(v),
    eAdresse(v.email),
    steuerId(ohneLeerzeichen(v.ustIdNr), "VA"),
    steuerId(v.steuernummer, "FC"),
  );
}

const kaeufer = (k: Kunde) =>
  gruppe(
    "ram:BuyerTradeParty",
    text("ram:ID", k.kundennummer),
    text("ram:Name", k.name),
    kontakt({ ansprechpartner: k.ansprechpartner }),
    anschrift(k),
    // BT-49: Ohne E-Mail dient die Leitweg-ID selbst als elektronische Adresse (Schema 0204).
    k.leitwegId && !k.email?.trim()
      ? gruppe("ram:URIUniversalCommunication", text("ram:URIID", k.leitwegId, ' schemeID="0204"'))
      : eAdresse(k.email),
    steuerId(ohneLeerzeichen(k.ustIdNr), "VA"),
  );

const position = (p: Position, index: number) =>
  gruppe(
    "ram:IncludedSupplyChainTradeLineItem",
    gruppe("ram:AssociatedDocumentLineDocument", text("ram:LineID", String(index + 1))),
    gruppe("ram:SpecifiedTradeProduct", text("ram:Name", p.bezeichnung), text("ram:Description", p.beschreibung)),
    gruppe(
      "ram:SpecifiedLineTradeAgreement",
      gruppe("ram:NetPriceProductTradePrice", text("ram:ChargeAmount", centAlsDezimal(p.einzelpreisCent))),
    ),
    gruppe(
      "ram:SpecifiedLineTradeDelivery",
      text("ram:BilledQuantity", String(Math.round(p.menge * 1000) / 1000), ` unitCode="${EINHEITEN[p.einheit]}"`),
    ),
    gruppe(
      "ram:SpecifiedLineTradeSettlement",
      gruppe(
        "ram:ApplicableTradeTax",
        text("ram:TypeCode", "VAT"),
        text("ram:CategoryCode", "E"),
        text("ram:RateApplicablePercent", "0"),
      ),
      gruppe(
        "ram:SpecifiedTradeSettlementLineMonetarySummation",
        text("ram:LineTotalAmount", centAlsDezimal(positionsbetrag(p))),
      ),
    ),
  );

/** BT-22: Rahmendaten ohne eigenes Feld in der Norm stehen als Bemerkung in der Rechnung. */
function bemerkungen(r: Rechnung): string {
  const k = r.rahmen ?? {};
  return [
    r.bezug && formatBezug(r.bezug),
    k.titel?.trim() && `Leistung: ${k.titel.trim()}`,
    (k.titel?.trim() || k.ort?.trim()) && `Termin: ${formatLeistung(r)}`,
    k.ort?.trim() && `Ort: ${k.ort.trim()}`,
    k.angebotsnummer?.trim() && `Angebot: ${k.angebotsnummer.trim()}`,
    k.freitext,
    HINWEIS_KLEINUNTERNEHMER,
  ]
    .map((t) => gruppe("ram:IncludedNote", text("ram:Content", t || undefined)))
    .join("");
}

export function erzeugeXml(r: Rechnung): string {
  const summe = centAlsDezimal(gesamtbetrag(r));
  const xrechnung = istXRechnung(r);
  const mehrtaegig = r.leistungBis !== undefined && r.leistungBis !== r.leistungVon;

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"` +
    ` xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"` +
    ` xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"` +
    ` xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">` +
    gruppe(
      "rsm:ExchangedDocumentContext",
      xrechnung && gruppe("ram:BusinessProcessSpecifiedDocumentContextParameter", text("ram:ID", "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0")),
      gruppe(
        "ram:GuidelineSpecifiedDocumentContextParameter",
        text("ram:ID", `urn:cen.eu:en16931:2017${xrechnung ? "#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0" : ""}`),
      ),
    ) +
    gruppe(
      "rsm:ExchangedDocument",
      text("ram:ID", r.nummer),
      text("ram:TypeCode", istStorno(r) ? "384" : "380"),
      datum("ram:IssueDateTime", r.datum),
      bemerkungen(r),
    ) +
    gruppe(
      "rsm:SupplyChainTradeTransaction",
      ...r.positionen.map(position),
      gruppe(
        "ram:ApplicableHeaderTradeAgreement",
        text("ram:BuyerReference", r.kunde.leitwegId),
        verkaeufer(r),
        kaeufer(r.kunde),
        gruppe("ram:BuyerOrderReferencedDocument", text("ram:IssuerAssignedID", r.rahmen?.bestellnummer)),
      ),
      // BT-72: (letzter) Leistungstag. Mehrtägige Leistungen nennen zusätzlich den Zeitraum (BG-14, weiter unten).
      gruppe(
        "ram:ApplicableHeaderTradeDelivery",
        gruppe("ram:ActualDeliverySupplyChainEvent", datum("ram:OccurrenceDateTime", r.leistungBis ?? r.leistungVon)),
      ),
      gruppe(
        "ram:ApplicableHeaderTradeSettlement",
        text("ram:PaymentReference", r.nummer),
        text("ram:InvoiceCurrencyCode", "EUR"),
        gruppe(
          "ram:SpecifiedTradeSettlementPaymentMeans",
          text("ram:TypeCode", "58"), // SEPA-Überweisung
          gruppe(
            "ram:PayeePartyCreditorFinancialAccount",
            text("ram:IBANID", ohneLeerzeichen(r.verkaeufer.iban)),
            text("ram:AccountName", r.verkaeufer.name),
          ),
          gruppe(
            "ram:PayeeSpecifiedCreditorFinancialInstitution",
            text("ram:BICID", ohneLeerzeichen(r.verkaeufer.bic)),
          ),
        ),
        gruppe(
          "ram:ApplicableTradeTax",
          text("ram:CalculatedAmount", "0.00"),
          text("ram:TypeCode", "VAT"),
          text("ram:ExemptionReason", HINWEIS_KLEINUNTERNEHMER),
          text("ram:BasisAmount", summe),
          text("ram:CategoryCode", "E"),
          text("ram:RateApplicablePercent", "0"),
        ),
        mehrtaegig &&
          gruppe(
            "ram:BillingSpecifiedPeriod",
            datum("ram:StartDateTime", r.leistungVon),
            datum("ram:EndDateTime", r.leistungBis!),
          ),
        !istStorno(r) && gruppe("ram:SpecifiedTradePaymentTerms", datum("ram:DueDateDateTime", r.faelligAm)),
        gruppe(
          "ram:SpecifiedTradeSettlementHeaderMonetarySummation",
          text("ram:LineTotalAmount", summe),
          text("ram:TaxBasisTotalAmount", summe),
          text("ram:TaxTotalAmount", "0.00", ' currencyID="EUR"'),
          text("ram:GrandTotalAmount", summe),
          text("ram:DuePayableAmount", summe),
        ),
        r.bezug &&
          gruppe(
            "ram:InvoiceReferencedDocument",
            text("ram:IssuerAssignedID", r.bezug.nummer),
            datum("ram:FormattedIssueDateTime", r.bezug.datum, "qdt"),
          ),
      ),
    ) +
    `</rsm:CrossIndustryInvoice>\n`
  );
}
