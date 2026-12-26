import { type RefObject, useEffect } from "react";

/** Base UI only focuses errors that are there when submitting; these arrive later. First in page order. */
export function useFocusFirstError(form: RefObject<HTMLFormElement | null>, errors: Record<string, string>) {
  useEffect(() => { [...(form.current?.querySelectorAll("input") ?? [])].find((input) => errors[input.name])?.focus(); }, [form, errors]);
}
