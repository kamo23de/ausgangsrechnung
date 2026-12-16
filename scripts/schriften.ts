import { readFileSync } from "node:fs";
import type { Schriften } from "../src/kern/index.ts";

const lade = (pfad: string) =>
  new Uint8Array(readFileSync(new URL(`../node_modules/@expo-google-fonts/source-sans-3/${pfad}`, import.meta.url)));

export const schriften: Schriften = {
  normal: lade("400Regular/SourceSans3_400Regular.ttf"),
  fett: lade("600SemiBold/SourceSans3_600SemiBold.ttf"),
};
