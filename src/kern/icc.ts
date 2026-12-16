/**
 * Baut ein minimales sRGB-Farbprofil (ICC v2.1). PDF/A verlangt ein eingebettetes
 * Profil; selbst erzeugt ist es wenige Hundert Byte groß und frei von fremden Rechten.
 */
export function srgbProfil(): Uint8Array {
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const s15 = (x: number) => u32(Math.round(x * 65536));
  const xyz = (x: number, y: number, z: number) => [...ascii("XYZ "), ...u32(0), ...s15(x), ...s15(y), ...s15(z)];
  const name = "sRGB";

  // Tonwertkurve als Tabelle mit 256 Stützstellen
  const kurve = [...ascii("curv"), ...u32(0), ...u32(256)];
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    const w = Math.round((v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * 65535);
    kurve.push(w >> 8, w & 255);
  }

  const daten: Record<string, number[]> = {
    desc: [
      ...ascii("desc"), ...u32(0), ...u32(name.length + 1), ...ascii(name), 0,
      ...u32(0), ...u32(0), 0, 0, 0, ...Array<number>(67).fill(0),
    ],
    cprt: [...ascii("text"), ...u32(0), ...ascii("CC0"), 0],
    wtpt: xyz(0.9642, 1, 0.8249),
    // sRGB-Primärfarben, an D50 angepasst
    rXYZ: xyz(0.43607, 0.22249, 0.01392),
    gXYZ: xyz(0.38515, 0.71687, 0.09708),
    bXYZ: xyz(0.14307, 0.06061, 0.7141),
    rTRC: kurve,
  };

  const namen = [...Object.keys(daten), "gTRC", "bTRC"];
  const orte: Record<string, [number, number]> = {};
  const inhalt: number[] = [];
  const start = 128 + 4 + namen.length * 12;
  for (const [tag, bytes] of Object.entries(daten)) {
    orte[tag] = [start + inhalt.length, bytes.length];
    inhalt.push(...bytes);
    while (inhalt.length % 4) inhalt.push(0);
  }
  orte.gTRC = orte.bTRC = orte.rTRC!; // Kurve wird gemeinsam genutzt

  const kopf = [
    ...u32(start + inhalt.length), ...u32(0), ...u32(0x02100000),
    ...ascii("mntrRGB XYZ "), 0x07, 0xea, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0,
    ...ascii("acsp"), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0),
    ...s15(0.9642), ...s15(1), ...s15(0.8249),
  ];
  while (kopf.length < 128) kopf.push(0);

  const tabelle = [...u32(namen.length), ...namen.flatMap((n) => [...ascii(n), ...u32(orte[n]![0]), ...u32(orte[n]![1])])];
  return new Uint8Array([...kopf, ...tabelle, ...inhalt]);
}
