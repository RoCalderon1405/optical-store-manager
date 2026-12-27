import { Field as Base } from "@base-ui/react/field";
import { useState } from "react";
import { Button } from "../../../common/Button";
import { Field } from "../../../common/Field";
import { PasswordField } from "../../../common/PasswordField";
import type { Database } from "../../../core/database/connection";
import type { Keys } from "../../../core/encryption/encryption";
import { AccessError } from "../domain";
import { openFromBackup } from "../use-cases";
import { AccessForm, Screen } from "./Screen";

/** First run on another device of the same store: the access comes inside its backup file. */
export function Restore({ database, onDone, onBack }: { database: Database; onDone: (email: string, keys: Keys) => void; onBack: () => void }) {
  const [file, setFile] = useState<File>();
  const [withCode, setWithCode] = useState(false);
  const [alert, setAlert] = useState("");
  // Leaving or switching in the middle would not stop the data from coming in.
  const [busy, setBusy] = useState(false);

  async function open(values: Record<string, unknown>) {
    setAlert("");
    setBusy(true);
    try {
      const secret = withCode ? { code: String(values.code) } : { password: String(values.password) };
      const { email, keys } = await openFromBackup(database, { file, ...secret });
      onDone(email, keys);
    } catch (e) {
      if (e instanceof AccessError && e.field === "form") setAlert(e.message);
      else throw e;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen key="restore" title="Abre tu respaldo">
      <p>En el otro dispositivo entra a Configuración, Respaldo y toca “Guardar archivo”. Pasa ese archivo a este dispositivo y elígelo aquí.</p>
      <p className="mt-2">¿Perdiste ese dispositivo? En tu Google Drive abre la carpeta «Gestor óptica» y descarga el archivo <b>más reciente</b>, ordenando por fecha aunque haya de varios dispositivos (si no abre, el anterior); ya dentro, toca «Conectar con Google» en Respaldo para juntar lo de los demás.</p>
      <AccessForm action="Abrir y entrar" working="Abriendo…" save={open}>
        <Base.Root name="file" className="ui-field">
          {/* Without `accept`: some phones grey out an extension they do not know. */}
          <Base.Label className="ui-button file">
            Elegir archivo
            <Base.Control type="file" disabled={busy} onChange={(event) => {
              const input = event.target as HTMLInputElement;
              const picked = input.files?.[0];
              input.value = ""; // picking the same file again must count
              if (picked) setFile(picked);
            }} />
          </Base.Label>
          {file && <Base.Description className="ui-hint text-center break-all">Archivo: {file.name}</Base.Description>}
          <Base.Error className="ui-error" role="alert" />
        </Base.Root>
        {withCode
          ? <Field name="code" label="Código de recuperación" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          : <PasswordField name="password" label="Contraseña" autoComplete="current-password" />}
        {alert && <p role="alert" className="ui-error mt-4">{alert}</p>}
      </AccessForm>
      <Button variant="text" className="mx-auto mt-2" disabled={busy} onClick={() => setWithCode(!withCode)}>{withCode ? "Usar mi contraseña" : "Olvidé mi contraseña"}</Button>
      {withCode && <p className="ui-hint">Para poner una contraseña nueva, ya dentro toca “Bloquear” y “Olvidé mi contraseña”.</p>}
      <Button className="mt-3" disabled={busy} onClick={onBack}>Volver</Button>
    </Screen>
  );
}
