import { useState } from "react";
import { Button } from "./Button";
import { Field, type FieldProps } from "./Field";

/** A password with a button to see what is being typed. */
export function PasswordField({ label, ...input }: Omit<FieldProps, "type" | "action" | "label"> & { label: string }) {
  const [shown, setShown] = useState(false);
  const verb = shown ? "Ocultar" : "Mostrar";
  return (
    <Field
      {...input}
      label={label}
      type={shown ? "text" : "password"}
      autoCapitalize="none"
      spellCheck={false}
      action={<Button aria-label={`${verb} ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>{verb}</Button>}
    />
  );
}
