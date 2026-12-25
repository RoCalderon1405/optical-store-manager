/** Respaldo: Google Drive, and the encrypted file that is saved and merged by hand. */
import { type ChangeEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../../../common/Button";
import { dateTime, today } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import type { Database } from "../../../core/database/connection";
import { DRIVE_SCOPE, GoogleError, hasPermission, isConfigured, signIn } from "../../../core/google/auth";
import type { Choices, Conflict, Vector } from "../domain";
import { backUp, type BackupSession, backupVector, exportFile, importFile, lastMerge, type LastMerge, sync, undoMerge } from "../use-cases";
import { Conflicts, type Views } from "./Conflicts";
import { driveWarnings, messageOf } from "./describe";
import "./backup.css";

/** Without `file`, what is being merged is in Drive. */
type Pending = { file?: Uint8Array; conflicts: Conflict[]; again: boolean };
type Where = "drive" | "save" | "merge" | "undo";
/** Times in es-MX already end in "a.m." or "p.m.": one period, not two. */
const sentence = (text: string) => text.replace(/\.?$/, ".");

export function Backup({ database, session, views, onMerged, onDirty }: {
  database: Database;
  session: BackupSession;
  views: Views;
  /** Something changed: what is already on screen has to be read again. */
  onMerged: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const status = useSyncExternalStore(session.subscribe, session.status);
  const [working, setWorking] = useState("");
  const [result, setResult] = useState<{ text: string; error?: boolean; where: Where }>();
  const [pending, setPending] = useState<Pending>();
  /** While the Google window is open: how to give up on it. */
  const [signing, setSigning] = useState<AbortController>();
  /** "Ahora no" to the question about updating. */
  const [later, setLater] = useState(false);
  /** A file that was just downloaded and nobody has confirmed. */
  const [download, setDownload] = useState<{ covered: Vector; time: Date }>();
  const [merge, setMerge] = useState<LastMerge>();
  const [merges, setMerges] = useState(0);
  /** The question about undoing is open; `failed`: what is here could not be backed up first. */
  const [undoing, setUndoing] = useState<{ failed: boolean }>();
  const notice = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const waiting = useRef<HTMLParagraphElement>(null);
  const choosing = !!pending;
  const permitted = hasPermission(DRIVE_SCOPE);
  const asking = permitted && !later && !working ? status.newer : undefined;

  // Leaving in the middle of a merge would lose its result or the choice it asks for.
  const unfinished = choosing || working === "Uniendo…" || working === "Actualizando…" || working === "Deshaciendo…";
  useEffect(() => { onDirty(unfinished); }, [unfinished, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  // A copy that cannot be read cannot be undone either.
  useEffect(() => { lastMerge(database).then(setMerge, () => setMerge(undefined)); }, [database, merges]);
  // Leaving or locking closes the Google window.
  useEffect(() => () => signing?.abort(), [signing]);
  // The control that was used is gone or was disabled: the focus goes to what happened.
  useEffect(() => { if (result) notice.current?.focus(); }, [result]);
  useEffect(() => { if (asking?.time) question.current?.focus(); }, [asking?.time]);
  useEffect(() => { if (signing) waiting.current?.focus(); }, [signing]);

  const say = (where: Where, text: string, error?: boolean) => setResult({ where, text, error });

  const merged = () => {
    onMerged();
    setMerges((n) => n + 1);
  };

  /** Looks at Drive and uploads; anything newer there is asked about, never merged here. */
  async function look() {
    setWorking("Buscando cambios…");
    try {
      const r = await session.run(backUp);
      if (!r.newer) say("drive", r.comparison === "same" ? "Todo está al día." : "Listo: el respaldo quedó en tu Drive.");
    } catch (e) {
      say("drive", messageOf(e), true);
    }
    setWorking("");
  }

  function connect() {
    setResult(undefined);
    setLater(false);
    if (hasPermission(DRIVE_SCOPE)) return void look();
    const stop = new AbortController();
    // Nothing is awaited before this: the browser would block the window.
    const permission = signIn(DRIVE_SCOPE, { signal: stop.signal });
    setSigning(stop);
    permission.then(
      () => {
        setSigning(undefined);
        session.connected();
        return look();
      },
      (e: unknown) => {
        setSigning(undefined);
        say("drive", messageOf(e), !(e instanceof GoogleError && e.code === "cancelled"));
      },
    );
  }

  async function update(choices?: Choices) {
    setResult(undefined);
    setWorking("Actualizando…");
    try {
      const r = await session.run((context) => sync({ ...context, choices }));
      if (r.changed) merged();
      if (r.conflicts.length) setPending({ conflicts: r.conflicts, again: !!choices });
      else {
        setPending(undefined);
        if (r.failure) say("drive", `${r.changed ? "Tus datos se actualizaron con los de tu Drive" : "Se quedó lo de este dispositivo"}, pero no se pudo subir el respaldo. ${messageOf(r.failure)}`, true);
        else say("drive", r.changed ? "Listo: tus datos se actualizaron con los de tu Drive."
          : r.newer ? "No se actualizaron tus datos."
          : choices ? "Listo: se quedó lo de este dispositivo; ningún dato cambió."
          : "Todo está al día.");
      }
    } catch (e) {
      say("drive", messageOf(e), true);
      // Without permission there is nothing to retry from the choice.
      if (!hasPermission(DRIVE_SCOPE)) setPending(undefined);
    }
    setWorking("");
  }

  async function save() {
    setResult(undefined);
    setDownload(undefined);
    setWorking("Preparando el archivo…");
    try {
      // Before the file: what gets saved later is not counted as inside it.
      const [covered, time] = [await backupVector(database), new Date()];
      const url = URL.createObjectURL(new Blob([(await exportFile(database, session.keys())) as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `respaldo-gestor-${today()}.gop`;
      link.click();
      // Revoking at once can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setDownload({ covered, time });
      say("save", "Se inició la descarga. El navegador no avisa si el archivo quedó guardado: revisa que esté en tus descargas.");
    } catch (e) {
      say("save", messageOf(e), true);
    }
    setWorking("");
  }

  async function confirmSaved() {
    try {
      await session.saved(download!.covered, download!.time);
      setDownload(undefined);
      say("save", "Anotado: ese archivo cuenta como tu último respaldo.");
    } catch (e) {
      say("save", messageOf(e), true);
    }
  }

  async function join(read: () => Promise<Uint8Array>, choices?: Choices) {
    setResult(undefined);
    setWorking("Uniendo…");
    try {
      const file = await read();
      const { changed, conflicts, keys } = await importFile({ database, keys: session.keys(), file, choices });
      session.adopt(keys);
      if (conflicts.length) setPending({ file, conflicts, again: !!choices });
      else {
        setPending(undefined);
        if (changed) merged();
        say("merge", changed ? "Listo: se unieron los datos del archivo."
          : choices ? "Listo: se quedó lo de este dispositivo; ningún dato cambió."
          : "Ese archivo no trae nada nuevo. No se cambió nada.");
      }
    } catch (e) {
      // With a choice pending it stays on screen, to retry or cancel.
      say("merge", messageOf(e), true);
    }
    setWorking("");
  }

  async function undo(first: boolean) {
    setResult(undefined);
    setWorking("Deshaciendo…");
    try {
      const { name, otherPassword } = merge!;
      // Going on after saving the file confirms that it is saved.
      if (!first && download) await session.saved(download.covered, download.time);
      await session.run((context) => undoMerge({ ...context, name, first }));
      setUndoing(undefined);
      setDownload(undefined);
      setMerge(undefined);
      onMerged();
      say("undo", ["Listo: se deshizo la unión.",
        isConfigured() && "Si esos datos están en tu Drive, «Buscar cambios» te los ofrecerá otra vez.",
        otherPassword && "La próxima vez que entres, usa la contraseña que tenías antes de la unión."].filter(Boolean).join(" "));
    } catch (e) {
      setUndoing({ failed: true });
      say("undo", e instanceof GoogleError ? `No se deshizo nada, porque no se pudo respaldar antes. ${e.message}` : messageOf(e), true);
    }
    setWorking("");
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // picking the same file again must count
    if (file) void join(async () => new Uint8Array(await file.arrayBuffer()));
  }

  // An earlier good news about Drive is no longer true once something failed.
  const outcome = (where: Where) => result?.where === where && !(where === "drive" && !result.error && status.error) && (
    <p ref={notice} tabIndex={-1} role={result.error ? "alert" : "status"} className={result.error ? "ui-error" : "outcome"}>{result.text}</p>
  );
  const warnings = driveWarnings(status.notices).map((text) => <p key={text} className="ui-warning">{text}</p>);

  if (pending) return (
    <>
      {pending.again && <p role="alert" className="ui-warning">Los datos de este dispositivo cambiaron mientras elegías. Revisa y vuelve a elegir.</p>}
      {outcome(pending.file ? "merge" : "drive")}
      {!pending.file && warnings}
      <Conflicts database={database} conflicts={pending.conflicts} otherLabel={pending.file ? "En el archivo" : "En tu Drive"} views={views} busy={!!working}
        onChoose={(choices) => void (pending.file ? join(async () => pending.file!, choices) : update(choices))}
        onCancel={() => {
          setPending(undefined);
          setLater(true);
          say(pending.file ? "merge" : "drive", pending.file ? "Cancelaste: no se cambió nada." : "Cancelaste: tus datos no cambiaron.");
        }} />
    </>
  );

  const busy = !!working || !!signing;
  /** Without the backup in Drive, the file is what protects what is here. */
  const byFile = !permitted || undoing?.failed;
  return (
    <>
      <p className="last-backup">
        {status.last ? <>Último respaldo de este dispositivo: <b>{sentence(dateTime(status.last.time))}</b></> : "Todavía no hay un respaldo guardado de este dispositivo."}
      </p>
      <section className="backup" aria-labelledby="drive-title">
        <h2 id="drive-title">Google Drive</h2>
        {!isConfigured() ? <p>Google Drive todavía no está disponible. Mientras tanto puedes guardar tus datos en el archivo de abajo.</p> : (
          <>
            {permitted ? <p>Mientras dure el permiso de Google, cada cambio se respalda solo.</p>
              : status.connected ? <p>El permiso de Google dura poco. Toca «Buscar cambios» para volver a respaldar.</p>
              : <p>Tu respaldo sube cifrado a una carpeta visible de tu Drive llamada «Gestor óptica». La app solo ve los archivos que ella misma crea.</p>}
            {warnings}
            {asking ? (
              <div className="ask">
                <p ref={question} tabIndex={-1}>
                  <b>Hay datos más nuevos en tu Drive, del {sentence(dateTime(asking.time))} ¿Actualizar?</b>
                  {asking.both && " Aquí también hay cambios: se juntarán los datos de los dos."}
                </p>
                <div className="conflict-actions">
                  <Button onClick={() => { setLater(true); say("drive", "No se cambió nada. Cuando quieras, toca «Buscar cambios»."); }}>Ahora no</Button>
                  <Button variant="solid" onClick={() => void update()}>Actualizar</Button>
                </div>
              </div>
            ) : signing ? (
              <>
                <p ref={waiting} tabIndex={-1} role="status" className="outcome">Completa el permiso en la ventana de Google.</p>
                <Button onClick={() => signing.abort()}>Cancelar</Button>
              </>
            ) : (
              <Button variant="solid" onClick={connect} disabled={busy}>{status.connected ? "Buscar cambios" : "Conectar con Google"}</Button>
            )}
            {outcome("drive")}
            {/* Not twice when it is already what the last button said. */}
            {!working && !!status.error && !(result?.error && result.text.endsWith(messageOf(status.error))) && (
              <p role="status" className="ui-error">
                No se pudo respaldar. {messageOf(status.error)}{" "}
                {permitted ? "Se volverá a intentar con el próximo cambio o con «Buscar cambios»." : "Toca «Buscar cambios» para intentarlo de nuevo."}
              </p>
            )}
            {status.busy && !working && <p role="status" className="note">Subiendo el respaldo…</p>}
          </>
        )}
      </section>
      <section className="backup" aria-labelledby="save-title">
        <h2 id="save-title">Guardar tus datos</h2>
        <p>El archivo va cifrado: solo se abre con tu contraseña o tu código de recuperación. Si pierdes los dos, nadie podrá abrirlo.</p>
        <Button variant={isConfigured() ? "outline" : "solid"} onClick={save} disabled={busy}>Guardar archivo</Button>
        {!undoing && outcome("save")}
        {download && !undoing && (
          <div className="ask">
            <p>¿Ya viste el archivo en tus descargas?</p>
            <Button onClick={() => void confirmSaved()}>Sí, ya está guardado</Button>
          </div>
        )}
      </section>
      <section className="backup" aria-labelledby="merge-title">
        <h2 id="merge-title">Unir un archivo</h2>
        <p>Elige el archivo guardado en otro dispositivo de tu óptica. Aquí no se borra nada: se juntan los datos de los dos.</p>
        {/* Without `accept`: some phones grey out an extension they do not know. */}
        <label className="ui-button file" aria-disabled={busy}>
          Elegir archivo
          <input type="file" onChange={pick} disabled={busy} />
        </label>
        {outcome("merge")}
      </section>
      {(merge || result?.where === "undo") && (
        <section className="backup" aria-labelledby="undo-title">
          <h2 id="undo-title">Última unión</h2>
          {merge && (
            <>
              <p>La última vez que se unieron datos en este dispositivo fue el {sentence(dateTime(merge.time))}</p>
              <Button onClick={() => { setResult(undefined); setDownload(undefined); setUndoing({ failed: false }); }} disabled={busy}>Deshacer la última unión</Button>
            </>
          )}
          {!undoing && outcome("undo")}
        </section>
      )}
      <Dialog open={!!undoing && !!merge} onClose={() => { if (!working) setUndoing(undefined); }} title="¿Deshacer la última unión?">
        {merge && (
          <div className="undo">
            <p>Los datos de este dispositivo volverán a como estaban justo antes de la unión del {sentence(dateTime(merge.time))}</p>
            <p><b>Se quitará de este dispositivo lo que trajo esa unión y también todo lo que capturaste aquí después.</b></p>
            {merge.otherPassword && <p>También volverá la contraseña que tenías antes de la unión: es la que usarás la próxima vez que entres.</p>}
            {permitted ? <p>Antes se respaldará en tu Drive lo que hay ahora. Ahí se queda: «Buscar cambios» te lo ofrecerá otra vez.</p>
              : <p>Ahora no hay conexión con Google Drive. Guarda antes un archivo con lo que hay ahora, para poder recuperarlo.</p>}
            {outcome("undo")}
            {outcome("save")}
            {byFile && <Button variant={permitted || download ? "outline" : "solid"} onClick={save} disabled={busy}>Guardar archivo</Button>}
            {permitted && <Button variant={download ? "outline" : "solid"} onClick={() => void undo(true)} disabled={busy}>Respaldar y deshacer</Button>}
            {byFile && <Button variant={download ? "solid" : "outline"} onClick={() => void undo(false)} disabled={busy}>{download ? "Ya está guardado, deshacer" : "Deshacer sin respaldar"}</Button>}
            <Button onClick={() => setUndoing(undefined)} disabled={busy}>Cancelar</Button>
            <p role="status" className="note">{working}</p>
          </div>
        )}
      </Dialog>
      <p role="status" className="note">{working}</p>
    </>
  );
}
