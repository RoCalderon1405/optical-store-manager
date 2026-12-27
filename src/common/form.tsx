/** What the forms of sales and money do: one save at a time, errors at their field and unsaved changes. */
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "./Button";
import { useFocusFirstError } from "./useFocusFirstError";
import { UserError } from "../shared/errors";
import { parsePesos } from "../shared/money";

/** Nothing typed is null; what cannot be read as money goes as NaN, which the rules refuse at its field. */
export const cents = (text: string) => (text.trim() ? parsePesos(text) ?? NaN : null);

/** The first message of each field, by its path. */
export const errorsOf = (error: z.ZodError | undefined): Record<string, string> =>
  Object.fromEntries((error?.issues ?? []).map((i) => [i.path.join("."), i.message]).reverse());

/** `stays` is a form that is still used after saving. */
export function useSave(form: RefObject<HTMLFormElement | null>, dirty: boolean, onDirty: (dirty: boolean) => void, stays = false) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  useFocusFirstError(form, errors);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  /** On any change: an error that stayed at an untouched field would stop the next save. */
  const clear = useCallback(() => {
    setErrors((e) => (Object.keys(e).length ? {} : e));
    setFailed("");
  }, []);

  /** `handled` takes the errors the form answers itself. After success it stays busy, unless it `stays`: the form is left. */
  async function run(action: () => Promise<void>, handled?: (e: unknown) => boolean | Promise<boolean>) {
    // A second tap must not save it twice.
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    clear();
    try {
      await action();
      if (!stays) return;
    } catch (e) {
      if (!(await handled?.(e))) {
        if (e instanceof z.ZodError) setErrors(errorsOf(e));
        else setFailed(e instanceof UserError ? e.message : "No se pudo guardar y no se cambió nada. Vuelve a intentar.");
      }
    }
    busy.current = false;
    setSaving(false);
  }

  return { errors, setErrors, failed, saving, alive, clear, run };
}

/** After a refused save: what was typed stays; what was not touched takes what is stored now, so saving again does not undo it. */
export const keepTyped = <T extends object>(typed: T, before: T, now: T): T =>
  Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v === before[k as keyof T] ? now[k as keyof T] : v])) as T;

/** What has no field of its own, then the buttons. */
export function FormEnd({ errors, failed, saving, label, onCancel }: { errors: Record<string, string>; failed: string; saving: boolean; label: string; onCancel: () => void }) {
  const general = errors[""] ?? errors.id ?? errors.saleId;
  return (
    <>
      {(failed || general) && <p role="alert" className="ui-error mt-4">{failed || general}</p>}
      <div className="form-actions">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button type="submit" variant="solid" disabled={saving}>{saving ? "Guardando…" : label}</Button>
      </div>
    </>
  );
}
