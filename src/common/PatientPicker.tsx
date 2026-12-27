/** Choosing one patient by name or phone. The caller searches: `common` does not know the patients. */
import { Field } from "@base-ui/react/field";
import { type KeyboardEvent, useId, useState } from "react";
import { showPhone } from "../shared/validation";
import { Button } from "./Button";
import "./picker.css";

const SHOWN = 8;

/** Enter in a search adds what was found first; it must not save the form. */
export const onEnter = (action: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  action();
};

export function PatientPicker({ title, value, name, find, onPick, none }: {
  title: string;
  /** The id of the chosen one. */
  value: string | null;
  /** Its name. */
  name?: string;
  find: (text: string) => { id: string; name: string; phone: string }[];
  onPick: (id: string | null) => void;
  /** Said when nobody matches. */
  none: string;
}) {
  const [q, setQ] = useState("");
  const id = useId();
  const found = q.trim() ? find(q).slice(0, SHOWN) : [];
  const pick = (chosen: string | null) => { onPick(chosen); setQ(""); };
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {value !== null ? (
        <div className="picked">
          <b>{name ?? "Paciente"}</b>
          <Button variant="text" aria-label="Quitar paciente" onClick={() => pick(null)}>Quitar</Button>
        </div>
      ) : (
        // A field of the form, so that it shows its error and takes the focus like the others.
        <Field.Root name="patientId">
          <Field.Control type="search" className="ui-input" aria-label="Buscar paciente" placeholder="Nombre o teléfono…" autoComplete="off" spellCheck={false}
            value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onEnter(() => { if (found[0]) pick(found[0].id); })} />
          {found.length > 0 && (
            <ul className="choices" aria-label="Pacientes encontrados">
              {found.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => pick(p.id)}><b>{p.name}</b><span>{showPhone(p.phone) || "Sin teléfono"}</span></button>
                </li>
              ))}
            </ul>
          )}
          <p role="status" className="ui-hint">{q.trim() && !found.length ? none : ""}</p>
          <Field.Error className="ui-error" role="alert" />
        </Field.Root>
      )}
    </section>
  );
}
