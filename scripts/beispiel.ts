import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { erzeugeRechnung, istXRechnung, type Rechnung } from "../src/kern/index.ts";
import { schriften } from "./schriften.ts";
import { pruefeDatei, pruefeXRechnung } from "./pruefer.ts";

const eingabe = process.argv[2] ?? "beispiele/workshop.json";
const rechnung = JSON.parse(readFileSync(eingabe, "utf8")) as Rechnung;
const { name, inhalt } = await erzeugeRechnung(rechnung, schriften);

mkdirSync("ausgabe", { recursive: true });
const ziel = `ausgabe/${name}`;
writeFileSync(ziel, inhalt);

console.log(`${ziel} (${Math.round(inhalt.length / 1024)} KB)`);
if (istXRechnung(rechnung)) {
  const e = await pruefeXRechnung(inhalt);
  console.log(`${e.szenario}: ${[...e.schema, ...e.regeln].join("\n  ") || "gültig, ohne Warnungen"}`);
  process.exitCode = e.gueltig ? 0 : 1;
} else {
  const ergebnis = await pruefeDatei(inhalt);
  console.log(`XML-Schema:       ${ergebnis.schema.length ? ergebnis.schema.join("\n  ") : "gültig"}`);
  console.log(`Geschäftsregeln:  ${ergebnis.regeln.length ? ergebnis.regeln.join("\n  ") : "gültig"}`);
  console.log(`PDF/A-3b:         ${ergebnis.pdfa.length ? ergebnis.pdfa.join("\n  ") : "gültig"} (${ergebnis.pdfaPruefungen} Prüfungen)`);
  process.exitCode = ergebnis.gueltig ? 0 : 1;
}
