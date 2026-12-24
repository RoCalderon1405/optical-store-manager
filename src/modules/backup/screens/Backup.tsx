/** Respaldo: the encrypted file that is saved and merged by hand. */
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { today } from "../../../common/dates";
import { Button } from "../../../common/Button";
import type { Database } from "../../../core/database/connection";
import type { Keys } from "../../../core/encryption/encryption";
import type { Choices, Conflict } from "../domain";
import { exportFile, importFile } from "../use-cases";
import { Conflicts, type Views } from "./Conflicts";
import { messageOf } from "./describe";
import "./backup.css";

type Pending = { file: Uint8Array; conflicts: Conflict[]; again: boolean };

export function Backup({ database, keys, views, onMerged, onDirty }: {
  database: Database;
  keys: Keys;
  views: Views;
  /** Something changed: what is already on screen has to be read again. */
  onMerged: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [working, setWorking] = useState("");
  const [result, setResult] = useState<{ text: string; error?: boolean; where: "save" | "merge" }>();
  const [pending, setPending] = useState<Pending>();
  const notice = useRef<HTMLParagraphElement>(null);
  const choosing = !!pending;

  useEffect(() => { onDirty(choosing); }, [choosing, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  // The control that was used is gone or was disabled: the focus goes to what happened.
  useEffect(() => { if (result) notice.current?.focus(); }, [result]);

  async function save() {
    setResult(undefined);
    setWorking("Preparando el archivo…");
    try {
      const url = URL.createObjectURL(new Blob([(await exportFile(database, keys)) as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `respaldo-gestor-${today()}.gop`;
      link.click();
      // Revoking at once can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setResult({ where: "save", text: "Se inició la descarga. El navegador no avisa si el archivo quedó guardado: revisa que esté en tus descargas." });
    } catch (e) {
      setResult({ where: "save", text: messageOf(e), error: true });
    }
    setWorking("");
  }

  async function join(read: () => Promise<Uint8Array>, choices?: Choices) {
    setResult(undefined);
    setWorking("Uniendo…");
    try {
      const file = await read();
      const { changed, conflicts } = await importFile({ database, keys, file, choices });
      if (conflicts.length) setPending({ file, conflicts, again: !!choices });
      else {
        setPending(undefined);
        if (changed) onMerged();
        setResult({
          where: "merge",
          text: changed ? "Listo: se unieron los datos del archivo."
            : choices ? "Listo: se quedó lo de este dispositivo; ningún dato cambió."
            : "Ese archivo no trae nada nuevo. No se cambió nada.",
        });
      }
    } catch (e) {
      // With a choice pending it stays on screen, to retry or cancel.
      setResult({ where: "merge", text: messageOf(e), error: true });
    }
    setWorking("");
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // picking the same file again must count
    if (file) void join(async () => new Uint8Array(await file.arrayBuffer()));
  }

  const outcome = (where: "save" | "merge") => result?.where === where && (
    <p ref={notice} tabIndex={-1} role={result.error ? "alert" : "status"} className={result.error ? "ui-error" : "outcome"}>{result.text}</p>
  );

  if (pending) return (
    <>
      {pending.again && <p role="alert" className="ui-warning">Los datos de este dispositivo cambiaron mientras elegías. Revisa y vuelve a elegir.</p>}
      {outcome("merge")}
      <Conflicts database={database} conflicts={pending.conflicts} otherLabel="En el archivo" views={views} busy={!!working}
        onChoose={(choices) => void join(async () => pending.file, choices)}
        onCancel={() => { setPending(undefined); setResult({ where: "merge", text: "Cancelaste: no se cambió nada." }); }} />
    </>
  );

  return (
    <>
      <section className="backup" aria-labelledby="save-title">
        <h2 id="save-title">Guardar tus datos</h2>
        <p>El archivo va cifrado: solo se abre con tu contraseña o tu código de recuperación. Si pierdes los dos, nadie podrá abrirlo.</p>
        <Button variant="solid" onClick={save} disabled={!!working}>Guardar archivo</Button>
        {outcome("save")}
      </section>
      <section className="backup" aria-labelledby="merge-title">
        <h2 id="merge-title">Unir un archivo</h2>
        <p>Elige el archivo guardado en otro dispositivo de tu óptica. Aquí no se borra nada: se juntan los datos de los dos.</p>
        {/* Without `accept`: some phones grey out an extension they do not know. */}
        <label className="ui-button file" aria-disabled={!!working}>
          Elegir archivo
          <input type="file" onChange={pick} disabled={!!working} />
        </label>
        {outcome("merge")}
      </section>
      <p role="status" className="note">{working}</p>
    </>
  );
}
