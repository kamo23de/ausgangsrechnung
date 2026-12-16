import { useEffect, useRef } from "preact/hooks";
import type { FertigeDatei } from "./pdf.ts";

export function Vorschau({ datei, herunterladen, schliesse }: { datei: FertigeDatei | undefined; herunterladen: () => void; schliesse: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!datei) return;
    dialog.current?.showModal();
    return () => {
      URL.revokeObjectURL(datei.url);
      if (datei.ansichtUrl) URL.revokeObjectURL(datei.ansichtUrl);
    };
  }, [datei]);

  return (
    <dialog ref={dialog} aria-label="Vorschau der Rechnung" onClose={schliesse}>
      {datei && (
        <>
          <div class="dialogkopf">
            <strong>{datei.name}</strong>
            <button type="button" class="haupt" onClick={herunterladen}>Herunterladen</button>
            <button type="button" onClick={() => dialog.current?.close()}>Schließen</button>
          </div>
          <iframe src={datei.ansichtUrl ?? datei.url} title="Vorschau der Rechnung" />
        </>
      )}
    </dialog>
  );
}
