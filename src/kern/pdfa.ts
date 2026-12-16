import { AFRelationship, PDFHexString, PDFName, PDFString, type PDFDocument } from "@cantoo/pdf-lib";
import { srgbProfil } from "./icc.ts";

const PROGRAMM = "ZUGFeRD-Rechnungen";

export interface PdfAngaben {
  titel: string;
  autor: string;
  zeitpunkt: Date;
}

const maskiere = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function xmp({ titel, autor, zeitpunkt }: PdfAngaben): string {
  const zeit = zeitpunkt.toISOString().replace(/\.\d+Z$/, "Z");
  const eigenschaft = (name: string, beschreibung: string) =>
    `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name>` +
    `<pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category>` +
    `<pdfaProperty:description>${beschreibung}</pdfaProperty:description></rdf:li>`;

  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${maskiere(titel)}</rdf:li></rdf:Alt></dc:title><dc:creator><rdf:Seq><rdf:li>${maskiere(autor)}</rdf:li></rdf:Seq></dc:creator></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><xmp:CreatorTool>${PROGRAMM}</xmp:CreatorTool><xmp:CreateDate>${zeit}</xmp:CreateDate><xmp:ModifyDate>${zeit}</xmp:ModifyDate><pdf:Producer>${PROGRAMM}</pdf:Producer></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${eigenschaft("DocumentFileName", "name of the embedded XML invoice file")}${eigenschaft("DocumentType", "INVOICE")}${eigenschaft("Version", "version of the Factur-X XML schema")}${eigenschaft("ConformanceLevel", "conformance level of the embedded Factur-X data")}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>
<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
}

/** Bettet das Rechnungs-XML ein und ergänzt alles, was PDF/A-3b verlangt. */
export async function macheZuZugferd(pdf: PDFDocument, xml: string, angaben: PdfAngaben): Promise<Uint8Array> {
  const { context, catalog } = pdf;
  const { titel, autor, zeitpunkt } = angaben;

  await pdf.attach(new TextEncoder().encode(xml), "factur-x.xml", {
    mimeType: "text/xml",
    description: "Rechnungsdaten im Format ZUGFeRD / Factur-X (EN 16931)",
    creationDate: zeitpunkt,
    modificationDate: zeitpunkt,
    // In Deutschland sind XML und Sichtteil gleichwertige Darstellungen der Rechnung.
    afRelationship: AFRelationship.Alternative,
  });

  pdf.setTitle(titel);
  pdf.setAuthor(autor);
  pdf.setCreator(PROGRAMM);
  pdf.setProducer(PROGRAMM);
  pdf.setCreationDate(zeitpunkt);
  pdf.setModificationDate(zeitpunkt);
  pdf.setLanguage("de-DE");

  const metadaten = context.stream(new TextEncoder().encode(xmp(angaben)), { Type: "Metadata", Subtype: "XML" });
  catalog.set(PDFName.of("Metadata"), context.register(metadaten));

  const profil = context.register(context.flateStream(srgbProfil(), { N: 3 }));
  catalog.set(
    PDFName.of("OutputIntents"),
    context.obj([
      {
        Type: "OutputIntent",
        S: "GTS_PDFA1",
        OutputConditionIdentifier: PDFString.of("sRGB"),
        Info: PDFString.of("sRGB"),
        DestOutputProfile: profil,
      },
    ]),
  );

  // Dateikennung aus dem Inhalt, damit gleiche Eingaben gleiche Dateien ergeben
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(xml + zeitpunkt.toISOString()));
  const id = PDFHexString.of([...new Uint8Array(hash).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join(""));
  context.trailerInfo.ID = context.obj([id, id]);

  return pdf.save();
}
