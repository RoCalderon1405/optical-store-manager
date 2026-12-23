import { Form } from "@base-ui/react/form";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { fieldErrors } from "../domain";

/** One step on its own page. The focus goes to its heading, so it is announced and Tab starts there. */
export function Screen({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-6">
      <p className="font-bold text-(--gris)">Gestor óptica</p>
      <h1 ref={heading} tabIndex={-1} className="mb-2 font-(family-name:--display) text-(length:--t5) leading-tight font-bold outline-none">{title}</h1>
      {children}
    </main>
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
