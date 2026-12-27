import { useState } from "react";
import { Button } from "../../../common/Button";
import { Field } from "../../../common/Field";
import { IosSteps, mustInstallFirst } from "../../../common/install";
import { PasswordField } from "../../../common/PasswordField";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import type { Keys } from "../../../core/encryption/encryption";
import { MIN_PASSWORD } from "../domain";
import { type Draft, prepareAccess, saveAccess } from "../use-cases";
import { Restore } from "./Restore";
import { AccessForm, Screen } from "./Screen";

type Done = (email: string, keys: Keys) => void;

export function Setup({ database, onDone, onRestored }: { database: Database; onDone: Done; onRestored: Done }) {
  const [draft, setDraft] = useState<Draft>();
  const [restoring, setRestoring] = useState(false);
  if (draft) return <Code draft={draft} save={async (typed) => onDone(draft.email, await saveAccess(database, draft, typed))} />;
  if (restoring) return <Restore database={database} onDone={onRestored} onBack={() => setRestoring(false)} />;
  // Nothing exists here yet: on iPhone and iPad it is the moment to install, before capturing anything.
  if (mustInstallFirst()) return (
    <Screen key="install" title="Instala la app">
      <p>En iPhone y iPad instálala antes de capturar datos: lo que guardas en el navegador no pasa a la app instalada.</p>
      <IosSteps />
    </Screen>
  );
  return (
    <Screen key="new" title="Crea tu acceso">
      <p>Con tu correo y una contraseña entrarás en este dispositivo.</p>
      {/* Before the form: on a second device, creating another access would make a different store. */}
      <Button className="mt-4" onClick={() => setRestoring(true)}>Ya uso la app en otro dispositivo</Button>
      <AccessForm action="Continuar" working="Preparando…" save={async (values) => setDraft(await prepareAccess(values))}>
        <Field name="email" label="Correo" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} />
        <PasswordField name="password" label="Contraseña" hint={`Mínimo ${MIN_PASSWORD} caracteres`} autoComplete="new-password" />
        <PasswordField name="repeat" label="Repetir contraseña" autoComplete="new-password" />
      </AccessForm>
    </Screen>
  );
}

function Code({ draft, save }: { draft: Draft; save: (typed: string) => Promise<unknown> }) {
  const [copyFailed, setCopyFailed] = useState(false);
  const copy = async () => {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(draft.recoveryCode);
      notify("Código copiado");
    } catch {
      setCopyFailed(true);
    }
  };
  return (
    <Screen key="code" title="Guarda tu código de recuperación">
      <p>Este código es la única forma de entrar si olvidas tu contraseña. Nadie puede volver a enviártelo. Guárdalo fuera de este dispositivo, por ejemplo anotado en papel.</p>
      <code data-testid="recovery-code" className="my-4 block rounded-[10px] border border-(--linea) bg-(--fondo) p-4 text-center text-xl font-bold text-balance select-all">{draft.recoveryCode}</code>
      <Button onClick={copy}>Copiar</Button>
      {copyFailed && <p role="alert" className="ui-error mt-2">No se pudo copiar. Selecciona el código o anótalo.</p>}
      <AccessForm action="Guardar y entrar" working="Guardando…" save={(values) => save(String(values.confirmation))}>
        <Field name="confirmation" label="Últimos 4 caracteres del código" hint="Para confirmar que lo guardaste" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
      </AccessForm>
    </Screen>
  );
}
