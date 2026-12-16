import { useCallback, useEffect, useState } from "preact/hooks";
import { beobachte, lade, speichere, type Daten } from "./speicher.ts";

/**
 * Im Browser abgelegte Liste. Jede Änderung geht vom gespeicherten Stand aus,
 * damit zwei offene Fenster sich nicht gegenseitig Einträge löschen.
 */
export function useAblage<K extends "kunden" | "rechnungen">(art: K, gespeichert: (ok: boolean) => void) {
  const [wert, setWert] = useState<Daten[K]>(() => lade(art));
  useEffect(() => beobachte(art, () => setWert(lade(art))), [art]);
  const aendere = useCallback((fn: (alt: Daten[K]) => Daten[K]) => {
    const neu = fn(lade(art));
    gespeichert(speichere(art, neu));
    setWert(neu);
  }, [art]);
  return [wert, aendere] as const;
}
