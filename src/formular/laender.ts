/** Auswählbare Länder als [Code, Name]; Deutschland zuerst, der Rest alphabetisch. */
export const LAENDER: readonly (readonly [code: string, name: string])[] = (() => {
  const namen = new Intl.DisplayNames("de", { type: "region" });
  const codes = "AT BE BG CH CY CZ DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK US".split(" ");
  const rest = codes.map((c) => [c, namen.of(c) ?? c] as const).sort((a, b) => a[1].localeCompare(b[1], "de"));
  return [["DE", "Deutschland"], ...rest];
})();
