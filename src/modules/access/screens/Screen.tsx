import { Form } from "@base-ui/react/form";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { fieldErrors } from "../domain";
import "./access.css";
import { Wall } from "./Wall";

/** What goes at the top of every step: the logo or name of the store, given from outside. */
export const BrandSlot = createContext<ReactNode>("Gestor óptica");

/**
 * One step on its own page. The focus goes to its heading, so it is announced and Tab starts there.
 * `round` is for a step short enough to fit a whole lens.
 */
export function Screen({ title, round, children }: { title: string; round?: boolean; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const brand = useContext(BrandSlot);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <div className="access">
      <Wall />
      <main className="access-lens" data-round={round || undefined}>
        <div className="access-content">
          <p className="access-brand">{brand}</p>
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}

/** A form whose button waits while `save` works, and which shows what `save` rejects. */
export function AccessForm({ save, action, working, children }: {
  save: (values: Record<string, unknown>) => Promise<unknown>;
  action: string;
  working: string;
  children: ReactNode;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Form
      errors={errors}
      // Any edit clears all the errors: a mismatch may be fixed in the other field.
      onChange={() => { if (Object.keys(errors).length) setErrors({}); }}
      onFormSubmit={async (values) => {
        setBusy(true);
        setFailed(false);
        try {
          await save(values);
        } catch (e) {
          const fields = fieldErrors(e);
          if (fields) setErrors(fields);
          else setFailed(true);
        }
        setBusy(false);
      }}
    >
      {children}
      {failed && <p role="alert" className="ui-error mt-4">No se pudo completar y no se cambió nada. Vuelve a intentar.</p>}
      <Button type="submit" variant="solid" disabled={busy} className="mt-6 w-full">{busy ? working : action}</Button>
    </Form>
  );
}
