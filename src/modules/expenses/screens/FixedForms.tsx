/** Creating, correcting or ending a fixed expense, and changing its amount. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, useRef, useState } from "react";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { cents, errorsOf, FormEnd, useSave } from "../../../common/form";
import { StaleNotice } from "../../../common/StaleNotice";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { StaleError } from "../../../shared/stale";
import { type FixedExpense, fixedData, fixedEditSchema, fixedSchema, newAmountSchema } from "../domain";
import { changeFixedAmount, createFixedExpense, listFixedExpenses, updateFixedExpense } from "../use-cases";
import { FixedExpenseValue } from "./ExpenseValue";
import { useOpened } from "./useOpened";

type Props = {
  database: Database;
  onDirty: (dirty: boolean) => void;
  onSaved: (id: string, stillOpen: () => boolean) => Promise<void>;
  onRead: () => Promise<void>;
  onCancel: () => void;
};

/** What is stored now, after a save was refused as stale. */
const reread = (database: Database, id: string) => listFixedExpenses(database).then((r) => r.values.find((f) => f.id === id), () => undefined);

const typed = ({ description, category, firstDay, lastDay }: FixedExpense) => ({ description, category, amount: "", firstDay, lastDay });

export function FixedForm({ database, fixed, categories, onDirty, onSaved, onRead, onCancel }: Props & {
  /** The one being corrected, as the list has it now. Absent when creating. */
  fixed?: FixedExpense;
  categories: string[];
}) {
  const [newId] = useState(() => crypto.randomUUID());
  const { opened, draft, setDraft, dirty, stale, forget, refused } = useOpened({
    current: fixed, data: fixedData, typed, onRead,
    blank: () => ({ description: "", category: "", amount: "", firstDay: today(), lastDay: "" }),
    read: (before) => reread(database, before.id),
  });
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, dirty, onDirty);

  const bind = (key: keyof typeof draft) => ({
    name: key, value: draft[key], autoComplete: "off", onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [key]: e.target.value })),
  });

  function save() {
    const { amount, ...rest } = draft;
    const data = { ...rest, amount: cents(amount) ?? NaN };
    const found = errorsOf((opened ? fixedEditSchema : fixedSchema).safeParse(data).error);
    if (Object.keys(found).length) return setErrors(found);
    forget();
    void run(async () => {
      const saved = opened ? await updateFixedExpense(database, opened.id, opened, rest) : await createFixedExpense(database, { ...data, id: newId });
      notify(opened ? "Cambios guardados" : "Gasto fijo guardado");
      await onSaved(saved.id, () => alive.current);
    }, refused);
  }

  return (
    <Form ref={form} className="money-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>{opened ? "Editar gasto fijo" : "Nuevo gasto fijo"}</h1>
      <Field {...bind("description")} label="Descripción" />
      {!opened && <Field {...bind("amount")} label="Cantidad al mes en pesos" inputMode="decimal" />}
      <Field {...bind("category")} label="Categoría (opcional)" list="fixed-categories" />
      <datalist id="fixed-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      <Field {...bind("firstDay")} label="Primer día" type="date" />
      <Field {...bind("lastDay")} label="Último día (opcional)" hint="Déjalo vacío mientras siga. Para terminarlo, pon el último día en que cuenta." type="date" />
      {stale && (
        <StaleNotice message={stale.message}>
          <FixedExpenseValue value={fixedData(stale.now)} />
        </StaleNotice>
      )}
      <FormEnd errors={errors} failed={failed} saving={saving} label={opened ? "Guardar cambios" : "Guardar gasto fijo"} onCancel={onCancel} />
    </Form>
  );
}

export function AmountForm({ database, fixed, onDirty, onSaved, onRead, onCancel }: Props & { fixed: FixedExpense }) {
  const [newId] = useState(() => crypto.randomUUID());
  const [opened, setOpened] = useState(fixed);
  // The first day keeps its amount: a new one starts later.
  const [suggested] = useState(() => (today() > fixed.firstDay ? today() : ""));
  const [from, setFrom] = useState(suggested);
  const [amount, setAmount] = useState("");
  const [stale, setStale] = useState<{ message: string; now: FixedExpense }>();
  const form = useRef<HTMLFormElement>(null);
  const dirty = amount !== "" || from !== suggested;
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, dirty, onDirty);

  if (!dirty && fixedData(fixed) !== fixedData(opened)) setOpened(fixed);

  function save() {
    const change = { id: newId, amount: cents(amount) ?? NaN, from };
    const found = errorsOf(newAmountSchema.safeParse(change).error);
    if (!found.from && from <= opened.firstDay) found.from = "Debe ser después del primer día del monto actual";
    if (!found.from && opened.lastDay && from > opened.lastDay) found.from = "Ese gasto fijo termina antes de esa fecha";
    if (Object.keys(found).length) return setErrors(found);
    setStale(undefined);
    void run(async () => {
      const saved = await changeFixedAmount(database, opened.id, opened, change);
      notify("Monto guardado");
      await onSaved(saved.id, () => alive.current);
    }, async (e) => {
      if (!(e instanceof StaleError)) return false;
      const now = await reread(database, opened.id);
      if (!now) return false;
      setOpened(now);
      setStale({ message: e.message, now });
      await onRead();
      return true;
    });
  }

  return (
    <Form ref={form} className="money-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>Cambiar monto</h1>
      <p><b>{opened.description}</b>: hoy dice {pesos(opened.amount)} al mes.</p>
      <Field name="amount" label="Nuevo monto al mes en pesos" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Field name="from" label="Desde qué día" hint="Los meses y días anteriores conservan el monto de antes." type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      {stale && (
        <StaleNotice message={stale.message}>
          <FixedExpenseValue value={fixedData(stale.now)} />
        </StaleNotice>
      )}
      <FormEnd errors={errors} failed={failed} saving={saving} label="Guardar monto" onCancel={onCancel} />
    </Form>
  );
}
