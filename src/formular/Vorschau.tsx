import { useEffect, useRef } from "preact/hooks";
import { ladeHerunter, type FertigeDatei } from "./pdf.ts";

export function Vorschau({ datei, schliesse }: { datei: FertigeDatei | undefined; schliesse: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!datei) return;
    dialog.current?.showModal();
    return () => URL.revokeObjectURL(datei.url);
  }, [datei]);

  return (
    <dialog ref={dialog} aria-label="Vorschau der Rechnung" onClose={schliesse}>
      {datei && (
        <>
          <div class="dialogkopf">
            <strong>{datei.name}</strong>
            <button type="button" class="haupt" onClick={() => ladeHerunter(datei)}>Herunterladen</button>
            <button type="button" onClick={() => dialog.current?.close()}>Schließen</button>
          </div>
          <iframe src={datei.url} title="Vorschau der Rechnung" />
        </>
      )}
    </dialog>
  );
}
