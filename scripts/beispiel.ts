import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dateiname, erzeugeRechnung, type Rechnung } from "../src/kern/index.ts";
import { schriften } from "./schriften.ts";
import { pruefeDatei } from "./pruefer.ts";

const eingabe = process.argv[2] ?? "beispiele/workshop.json";
const rechnung = JSON.parse(readFileSync(eingabe, "utf8")) as Rechnung;
const pdf = await erzeugeRechnung(rechnung, schriften);

mkdirSync("ausgabe", { recursive: true });
const ziel = `ausgabe/${dateiname(rechnung)}`;
writeFileSync(ziel, pdf);

const ergebnis = await pruefeDatei(pdf);
console.log(`${ziel} (${Math.round(pdf.length / 1024)} KB)`);
console.log(`XML-Schema:       ${ergebnis.schema.length ? ergebnis.schema.join("\n  ") : "gültig"}`);
console.log(`Geschäftsregeln:  ${ergebnis.regeln.length ? ergebnis.regeln.join("\n  ") : "gültig"}`);
console.log(`PDF/A-3b:         ${ergebnis.pdfa.length ? ergebnis.pdfa.join("\n  ") : "gültig"} (${ergebnis.pdfaPruefungen} Prüfungen)`);
process.exitCode = ergebnis.gueltig ? 0 : 1;
