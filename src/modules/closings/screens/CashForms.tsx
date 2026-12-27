/** Putting money in or taking it out, and counting the drawer. Pages, so that back does not discard what was typed. */
import { Form } from "@base-ui/react/form";
import { useRef, useState } from "react";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { cents, errorsOf, FormEnd, useSave } from "../../../common/form";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { countSchema, movementSchema } from "../domain";
import { addCashMovement, countCash } from "../use-cases";
import { differenceWords } from "./words";

type Props = { database: Database; onDirty: (dirty: boolean) => void; onDone: () => void; onCancel: () => void };

const DIRECTIONS = [["in", "Meter dinero a la caja"], ["out", "Sacar dinero de la caja"]] as const;

export function MovementForm({ database, onDirty, onDone, onCancel }: Props) {
  // Made when the form opens: saving it twice stores one.
  const [id] = useState(() => crypto.randomUUID());
  const [first] = useState(() => ({ direction: "" as "" | "in" | "out", amount: "", date: today(), reason: "" }));
  const [draft, setDraft] = useState(first);
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, JSON.stringify(draft) !== JSON.stringify(first), onDirty);
  const set = (change: Partial<typeof first>) => setDraft((d) => ({ ...d, ...change }));

  function save() {
    // Typed always positive: the direction gives the sign.
    const typed = cents(draft.amount) ?? NaN;
    const data = { id, date: draft.date, cents: draft.direction === "out" ? -typed : typed, reason: draft.reason };
    const found = errorsOf(movementSchema(today()).safeParse(data).error);
    if (!draft.direction) found.direction = "Elige si metes o sacas dinero";
    // '' would be saved as today.
    if (!draft.date) found.date = "Escribe la fecha";
    if (Object.keys(found).length) return setErrors(found);
    void run(async () => {
      await addCashMovement(database, data, today());
      notify("Movimiento guardado");
      if (!alive.current) return;
      onDirty(false);
      onDone();
    });
  }

  return (
    <Form ref={form} className="closings-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>Meter o sacar dinero</h1>
      <p>Las ventas y los gastos ya se cuentan solos: no los registres aquí.</p>
      <fieldset className="closings-choice" aria-describedby={errors.direction ? "direction-error" : undefined}>
        <legend>¿Qué vas a hacer?</legend>
        {DIRECTIONS.map(([value, label]) => (
          <label key={value} className="ui-checkbox">
            <input type="radio" name="direction" checked={draft.direction === value} onChange={() => set({ direction: value })} />
            {label}
          </label>
        ))}
        {errors.direction && <p id="direction-error" role="alert" className="ui-error">{errors.direction}</p>}
      </fieldset>
      <Field name="cents" label="Cantidad en pesos" inputMode="decimal" autoComplete="off" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
      <Field name="date" label="Fecha" type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} />
      <Field name="reason" label="Motivo" autoComplete="off" value={draft.reason} onChange={(e) => set({ reason: e.target.value })} />
      <FormEnd errors={errors} failed={failed} saving={saving} label="Guardar movimiento" onCancel={onCancel} />
    </Form>
  );
}

export function CountForm({ database, onDirty, onDone, onCancel }: Props) {
  const [id] = useState(() => crypto.randomUUID());
  // Never the expected amount: the person has to count.
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, !!(counted || note), onDirty);

  function save() {
    const data = { id, counted: cents(counted) ?? NaN, note };
    const found = errorsOf(countSchema(today()).safeParse(data).error);
    if (Object.keys(found).length) return setErrors(found);
    void run(async () => {
      const saved = await countCash(database, data, today(), new Date());
      notify(`Conteo guardado. ${differenceWords(saved.count, saved.starting)}`);
      if (!alive.current) return;
      onDirty(false);
      onDone();
    });
  }

  return (
    <Form ref={form} className="closings-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>Contar la caja</h1>
      <p>Cuenta el efectivo que hay y escríbelo. Al guardar verás cuánto debía haber y la diferencia.</p>
      <p>Hazlo al cerrar el día: lo que cobres o pagues hoy en efectivo después de contar ya no se sumará mañana.</p>
      <Field name="counted" label="Efectivo contado en pesos" inputMode="decimal" autoComplete="off" value={counted} onChange={(e) => setCounted(e.target.value)} />
      <Field name="note" label="Nota (opcional)" autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
      <FormEnd errors={errors} failed={failed} saving={saving} label="Guardar conteo" onCancel={onCancel} />
    </Form>
  );
}
