/** One expense: what it says, marking it paid, and voiding or restoring it. */
import { Form } from "@base-ui/react/form";
import { useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { today } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import { Field } from "../../../common/Field";
import { errorsOf, useSave } from "../../../common/form";
import { MethodSelect } from "../../../common/MethodSelect";
import { StaleNotice } from "../../../common/StaleNotice";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { StaleError } from "../../../shared/stale";
import { type Expense, expenseData, expenseSchema, expenseState } from "../domain";
import { updateExpense } from "../use-cases";
import { ExpenseValue } from "./ExpenseValue";

type Props = {
  database: Database;
  expense: Expense;
  onDirty: (dirty: boolean) => void;
  onRead: () => Promise<void>;
};

/** Mounted when the dialog opens, so it starts clean each time. */
function PayForm({ database, expense, onDirty, onRead, onDone }: Props & { onDone: () => void }) {
  const [paidDate, setPaidDate] = useState(today);
  const [method, setMethod] = useState(expense.method);
  const [stale, setStale] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, clear, run } = useSave(form, false, onDirty, true);

  function save() {
    const data = { ...expense, paidDate, method };
    const found = errorsOf(expenseSchema(today()).safeParse(data).error);
    if (!paidDate) found.paidDate = "Escribe la fecha de pago";
    if (Object.keys(found).length) return setErrors(found);
    setStale("");
    void run(async () => {
      await updateExpense(database, expense.id, expense, data, today());
      notify("Pago guardado");
      await onRead();
      onDone();
    }, async (e) => {
      if (!(e instanceof StaleError)) return false;
      await onRead();
      setStale(e.message);
      return true;
    });
  }

  return (
    <Form ref={form} errors={errors} onFormSubmit={save} onChange={clear}>
      <Field name="paidDate" label="Fecha de pago" type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
      <MethodSelect value={method} onChange={(m) => { setMethod(m); clear(); }} />
      {stale && (
        <StaleNotice message={stale}>
          <ExpenseValue value={expenseData(expense)} />
        </StaleNotice>
      )}
      {(failed || errors.date) && <p role="alert" className="ui-error mt-4">{failed || errors.date}</p>}
      <div className="form-actions">
        <Button onClick={onDone} disabled={saving}>Volver</Button>
        <Button type="submit" variant="solid" disabled={saving}>{saving ? "Guardando…" : "Guardar pago"}</Button>
      </div>
    </Form>
  );
}

export function ExpenseRecord({ database, expense, onDirty, onRead, wide, onBack, onEdit }: Props & { wide: boolean; onBack: () => void; onEdit: () => void }) {
  const [asking, setAsking] = useState<"pay" | "void">();
  const [stale, setStale] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const { errors, failed, saving, clear, run } = useSave(form, false, onDirty, true);
  const state = expenseState(expense);
  const problem = failed || Object.values(errors)[0] || stale;

  function setVoided(voided: boolean) {
    setStale("");
    void run(async () => {
      await updateExpense(database, expense.id, expense, { ...expense, voided }, today());
      notify(voided ? "Cambios guardados: gasto anulado" : "Cambios guardados: gasto restaurado");
      await onRead();
      setAsking(undefined);
    }, async (e) => {
      setAsking(undefined);
      if (!(e instanceof StaleError)) return false;
      await onRead();
      setStale("Este gasto cambió; no se guardó nada. Revísalo y vuelve a intentar.");
      return true;
    });
  }

  return (
    <div className="record money-record">
      {!wide && <Button variant="text" className="back" onClick={onBack}>‹ Volver</Button>}
      <h1 tabIndex={-1}>{expense.description}</h1>
      <b className="money-amount">{pesos(expense.amount)}</b>
      <span className={`money-state ${state === "Por pagar" ? "alert" : ""}`}>{state}</span>
      {expense.voided && <p>Está anulado: no cuenta en la caja ni en el resultado.</p>}
      <ExpenseValue value={expenseData(expense)} brief />
      {problem && <p role="alert" className="ui-error">{problem}</p>}
      <div className="money-actions">
        {state === "Por pagar" && <Button variant="solid" onClick={() => { clear(); setStale(""); setAsking("pay"); }}>Marcar como pagado</Button>}
        <Button onClick={onEdit}>Editar</Button>
        {expense.voided
          ? <Button onClick={() => setVoided(false)} disabled={saving}>Restaurar gasto</Button>
          : <Button onClick={() => { clear(); setStale(""); setAsking("void"); }}>Anular gasto</Button>}
      </div>
      <Dialog open={asking === "pay"} onClose={() => setAsking(undefined)} title="Marcar como pagado">
        <PayForm database={database} expense={expense} onDirty={onDirty} onRead={onRead} onDone={() => setAsking(undefined)} />
      </Dialog>
      <Dialog open={asking === "void"} onClose={() => { if (!saving) setAsking(undefined); }} title="¿Anular el gasto?">
        <p className="mt-3">Dejará de contar en la caja y en el resultado. Seguirá en la lista de anulados y lo puedes restaurar.</p>
        <div className="form-actions">
          <Button onClick={() => setAsking(undefined)} disabled={saving}>Volver</Button>
          <Button variant="solid" onClick={() => setVoided(true)} disabled={saving}>{saving ? "Guardando…" : "Sí, anular"}</Button>
        </div>
      </Dialog>
    </div>
  );
}
