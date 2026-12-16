import { zipSync } from "fflate";

/**
 * Packt Dateien in ein ZIP. Gleiche Namen bekommen einen Zusatz: "2026/1" und "2026-1"
 * ergeben denselben Dateinamen, und macOS und Windows unterscheiden Groß- und Kleinschreibung nicht.
 */
export function packeZip(dateien: { name: string; inhalt: Uint8Array }[]): Uint8Array {
  const vergeben = new Set<string>();
  const eintraege: Record<string, Uint8Array> = {};
  for (const { name, inhalt } of dateien) {
    const [, stamm, endung] = /^(.*?)(\.[^.]*)?$/s.exec(name)!;
    let frei = name;
    for (let n = 2; vergeben.has(frei.toLowerCase()); n++) frei = `${stamm}_${n}${endung ?? ""}`;
    vergeben.add(frei.toLowerCase());
    eintraege[frei] = inhalt;
  }
  return zipSync(eintraege, { level: 6 });
}
