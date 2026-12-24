/** The fields of a patient, the same in the app and on the public registration page. */
import { type InputHTMLAttributes, type ReactNode, type RefObject, useEffect } from "react";
import { Field } from "../../../common/Field";
import type { PatientDraft } from "../domain";

type Bind = (key: keyof PatientDraft) => InputHTMLAttributes<HTMLInputElement> & { name: string };

export function PatientFields({ bind, guardian, afterPhone, birthWarning }: { bind: Bind; guardian: boolean; afterPhone?: ReactNode; birthWarning?: ReactNode }) {
  return (
    <>
      <Field {...bind("name")} label="Nombre completo" autoCapitalize="words" />
      <Field {...bind("phone")} label="Teléfono" hint="10 dígitos" type="tel" />
      {afterPhone}
      <Field {...bind("email")} label="Correo (opcional)" inputMode="email" autoCapitalize="none" spellCheck={false} />
      <Field {...bind("birthDate")} label="Fecha de nacimiento (opcional)" type="date" warning={birthWarning} />
      {guardian && (
        <>
          <Field {...bind("guardianName")} label="Nombre de su mamá, papá o tutor" autoCapitalize="words" />
          <Field {...bind("guardianPhone")} label="Teléfono del tutor (opcional)" type="tel" />
        </>
      )}
    </>
  );
}

/** Base UI only focuses errors that are there when submitting; these arrive later. First in page order. */
export function useFocusFirstError(form: RefObject<HTMLFormElement | null>, errors: Record<string, string>) {
  useEffect(() => { [...(form.current?.querySelectorAll("input") ?? [])].find((input) => errors[input.name])?.focus(); }, [form, errors]);
}
