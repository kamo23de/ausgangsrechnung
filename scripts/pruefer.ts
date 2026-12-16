import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { check, extract } from "@stafyniaksacha/facturx";
import { createValidator } from "@typfolio/verapdf-wasm";
import { validate } from "xrechnung-validator";

const wasm = readFileSync(fileURLToPath(import.meta.resolve("@typfolio/verapdf-wasm/verapdf.wasm")));
const verapdf = await createValidator({ wasm });

/** Prüft eine fertige Datei mit fremden Werkzeugen: Schema, Geschäftsregeln und PDF/A-3b. */
export async function pruefeDatei(pdf: Uint8Array) {
  const eingebettet = await extract({ pdf: Buffer.from(pdf), check: false });
  const xml = await check({ xml: eingebettet.xml, flavor: "facturx", level: "en16931", schematron: true });
  const pdfa = verapdf.validate(pdf, { flavour: "3b" });
  return {
    xml: eingebettet.xml,
    schema: xml.errors.map(String),
    regeln: (xml.schematronErrors ?? []).map((f) => f.message),
    regelnGeprueft: xml.schematronValid !== undefined,
    pdfa: pdfa.failedRules.map((f) => `${f.clause}-${f.test}: ${f.message}`),
    pdfaPruefungen: pdfa.totalAssertions,
    gueltig: xml.valid && xml.schematronValid === true && pdfa.compliant,
  };
}

/** Prüft eine XRechnung mit Schema und Regeln der KoSIT, auch Warnungen zählen. */
export async function pruefeXRechnung(xml: Uint8Array | string) {
  const e = await validate(xml);
  return {
    szenario: e.scenario,
    schema: e.schemaErrors.map((f) => f.message),
    regeln: [...e.errors, ...e.warnings].map((f) => `${f.code}: ${f.text}`),
    gueltig: e.valid,
  };
}
