import { type ReactNode, useState } from "react";
import { Button } from "../../../common/Button";
import { Field } from "../../../common/Field";
import { PasswordField } from "../../../common/PasswordField";
import type { Database } from "../../../core/database/connection";
import type { Keys } from "../../../core/encryption/encryption";
import { MIN_PASSWORD } from "../domain";
import { recover, unlock } from "../use-cases";
import { AccessForm, Screen } from "./Screen";

export function Unlock({ database, email, onOpen, notice }: { database: Database; email: string; onOpen: (keys: Keys) => void; notice?: ReactNode }) {
  const [forgot, setForgot] = useState(false);
  // Read-only, but in the form: that is how password managers know whose password it is.
  const who = <Field name="email" label="Correo" value={email} readOnly autoComplete="username" />;

  if (forgot) return (
    <Screen key="recover" title="Recupera tu acceso">
      <p>Escribe tu código de recuperación y una contraseña nueva.</p>
      <AccessForm action="Cambiar contraseña y entrar" working="Cambiando…" save={async (values) => onOpen(await recover(database, values))}>
        {who}
        <Field name="code" label="Código de recuperación" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        <PasswordField name="password" label="Contraseña nueva" hint={`Mínimo ${MIN_PASSWORD} caracteres`} autoComplete="new-password" />
        <PasswordField name="repeat" label="Repetir contraseña" autoComplete="new-password" />
      </AccessForm>
      <Button className="mt-3" onClick={() => setForgot(false)}>Volver</Button>
    </Screen>
  );

  return (
    <Screen key="unlock" title="Entrar" round>
      <AccessForm action="Entrar" working="Entrando…" save={async (values) => onOpen(await unlock(database, String(values.password)))}>
        {who}
        <PasswordField name="password" label="Contraseña" autoComplete="current-password" />
      </AccessForm>
      <Button variant="text" className="mx-auto mt-2" onClick={() => setForgot(true)}>Olvidé mi contraseña</Button>
      {notice}
    </Screen>
  );
}
