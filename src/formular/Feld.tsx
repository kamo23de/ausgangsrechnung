import type { ComponentChildren, InputHTMLAttributes } from "preact";
import { useId } from "preact/hooks";

interface FeldProps {
  label: string;
  wert: string;
  setze: (wert: string) => void;
  fehler?: string;
  hinweis?: string;
  pflicht?: boolean;
  mehrzeilig?: boolean;
  /** Auswahlmöglichkeiten; macht aus dem Feld ein Auswahlfeld */
  auswahl?: readonly (readonly [wert: string, text: string])[];
  klasse?: string;
  /** Steht unter dem Feld, z. B. ein Knopf */
  zusatz?: ComponentChildren;
  eingabe?: InputHTMLAttributes<HTMLInputElement>;
}

export function Feld({ label, wert, setze, fehler, hinweis, pflicht, mehrzeilig, auswahl, klasse = "", zusatz, eingabe }: FeldProps) {
  const id = useId();
  const gemeinsam = {
    id,
    value: wert,
    "aria-invalid": fehler ? true : undefined,
    "aria-describedby": fehler || hinweis ? `${id}-info` : undefined,
    "aria-required": pflicht || undefined,
  };
  return (
    <div class={`feld ${klasse}`}>
      <label for={id}>
        {label}
        {pflicht && <span aria-hidden="true"> *</span>}
      </label>
      {auswahl ? (
        <select {...gemeinsam} onChange={(e) => setze(e.currentTarget.value)}>
          {auswahl.map(([w, t]) => (
            <option key={w} value={w}>{t}</option>
          ))}
        </select>
      ) : mehrzeilig ? (
        <textarea {...gemeinsam} rows={3} onInput={(e) => setze(e.currentTarget.value)} />
      ) : (
        <input type="text" autocomplete="off" {...eingabe} {...gemeinsam} onInput={(e) => setze(e.currentTarget.value)} />
      )}
      {(fehler || hinweis) && (
        <p id={`${id}-info`} class={fehler ? "fehler" : "hinweis"}>{fehler ?? hinweis}</p>
      )}
      {zusatz}
    </div>
  );
}

export function Abschnitt({ titel, children }: { titel: string; children: ComponentChildren }) {
  return (
    <fieldset>
      <legend>{titel}</legend>
      <div class="raster">{children}</div>
    </fieldset>
  );
}
