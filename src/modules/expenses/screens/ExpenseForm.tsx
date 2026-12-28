/** A new expense, the correction of one, or the payment of a fixed expense. A page, so that back does not discard what was typed. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, useRef, useState } from "react";
import { Checkbox } from "../../../common/Checkbox";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { cents, errorsOf, FormEnd, useSave } from "../../../common/form";
import { MethodSelect } from "../../../common/MethodSelect";
import { StaleNotice } from "../../../common/StaleNotice";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { type Method, typedPesos } from "../../../shared/money";
import { type Expense, expenseData, expenseSchema, type FixedExpense } from "../domain";
import { createExpense, listExpenses, updateExpense } from "../use-cases";
import { ExpenseValue } from "./ExpenseValue";
import { useOpened } from "../../../common/useOpened";

/** As it is in the fields. */
const typed = (e: Expense) => ({
  date: e.date, category: e.category, description: e.description, supplier: e.supplier, amount: typedPesos(e.amount),
  method: e.method, paid: !!e.paidDate, paidDate: e.paidDate || today(), affectsResult: e.affectsResult,
});
type Typed = ReturnType<typeof typed>;

/** What a new one starts with: paid today. `fixed` is the fixed expense it pays. */
function blank(fixed?: FixedExpense): Typed {
  const now = today();
  return {
    date: now, category: fixed?.category ?? "", description: fixed?.description ?? "", supplier: "", amount: fixed ? typedPesos(fixed.amount) : "",
    method: "Efectivo", paid: true, paidDate: now, affectsResult: !fixed,
  };
}

export function ExpenseForm({ database, expense, fixed, categories, onDirty, onSaved, onRead, onCancel }: {
  database: Database;
  /** The one being corrected, as the list has it now. Absent when creating. */
  expense?: Expense;
  /** The fixed expense a new one pays. */
  fixed?: FixedExpense;
  categories: string[];
  onDirty: (dirty: boolean) => void;
  onSaved: (id: string, stillOpen: () => boolean) => Promise<void>;
  /** The stored data turned out to be other than the screen's. */
  onRead: () => Promise<void>;
  onCancel: () => void;
}) {
  // Made when the form opens: saving it twice stores one.
  const [newId] = useState(() => crypto.randomUUID());
  const { opened, draft, setDraft, dirty, stale, forget, refused } = useOpened({
    current: expense, data: expenseData, typed, blank: () => blank(fixed), onRead,
    read: (before) => listExpenses(database).then((r) => r.values.find((x) => x.id === before.id)),
  });
  const [fixedId] = useState(expense ? expense.fixedId : fixed?.id ?? null);
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, dirty, onDirty);

  /** On a new one the payment date follows the expense date until it is typed by hand; never into the future. */
  const [follows, setFollows] = useState(!expense);
  const set = (change: Partial<Typed>) => setDraft((d) => ({ ...d, ...change }));
  const setDate = (date: string) => set({ date, ...(follows && { paidDate: date && date < today() ? date : today() }) });
  const bind = (key: "date" | "category" | "description" | "supplier" | "amount" | "paidDate") => ({
    name: key, value: draft[key], autoComplete: "off", onChange: (e: ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.value }),
  });

  function save() {
    const data = {
      date: draft.date, category: draft.category, description: draft.description, supplier: draft.supplier, amount: cents(draft.amount) ?? NaN,
      method: draft.method, paidDate: draft.paid ? draft.paidDate : "", affectsResult: fixedId === null && draft.affectsResult, fixedId, voided: opened?.voided ?? false,
    };
    const found = errorsOf(expenseSchema(today()).safeParse(data).error);
    // '' would be saved as not paid.
    if (draft.paid && !draft.paidDate) found.paidDate = "Escribe la fecha de pago";
    if (Object.keys(found).length) return setErrors(found);
    forget();
    void run(async () => {
      const saved = opened ? await updateExpense(database, opened.id, opened, data, today()) : await createExpense(database, { ...data, id: newId }, today());
      notify(opened ? "Cambios guardados" : "Gasto guardado");
      await onSaved(saved.id, () => alive.current);
    }, refused);
  }

  return (
    <Form ref={form} className="money-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>{opened ? "Editar gasto" : fixed ? "Registrar pago" : "Nuevo gasto"}</h1>
      <Field {...bind("description")} label="Descripción" />
      <Field {...bind("amount")} label="Cantidad en pesos" inputMode="decimal" />
      <Field {...bind("date")} label="Fecha del gasto" type="date" onChange={(e) => setDate(e.target.value)} />
      <Field {...bind("category")} label="Categoría (opcional)" list="expense-categories" />
      <datalist id="expense-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      <Field {...bind("supplier")} label="Proveedor (opcional)" />
      <MethodSelect value={draft.method} onChange={(method: Method) => { set({ method }); clear(); }} />
      <Checkbox label="Ya está pagado" checked={draft.paid} onChange={(e) => set({ paid: e.target.checked })} />
      {draft.paid && <Field {...bind("paidDate")} label="Fecha de pago" type="date" onChange={(e) => { setFollows(false); set({ paidDate: e.target.value }); }} />}
      <Checkbox label="Afecta el resultado del mes" checked={fixedId === null && draft.affectsResult} disabled={fixedId !== null} aria-describedby="result-hint"
        onChange={(e) => set({ affectsResult: e.target.checked })} />
      <span id="result-hint" className="ui-hint">
        {fixedId !== null
          ? "Es el pago de un gasto fijo, que ya cuenta día por día en el resultado. Este pago solo cuenta en la caja."
          : "Desmárcalo si pagas al laboratorio o mercancía cuyo costo ya se cuenta en las ventas: si no, se restaría dos veces."}
      </span>
      {stale && (
        <StaleNotice message={stale.message}>
          <ExpenseValue value={expenseData(stale.now)} />
        </StaleNotice>
      )}
      <FormEnd errors={errors} failed={failed} saving={saving} label={opened ? "Guardar cambios" : "Guardar gasto"} onCancel={onCancel} />
    </Form>
  );
}
