/** How an order goes: status, laboratory, promised date and payment dates. */
import { Form } from "@base-ui/react/form";
import { useRef, useState } from "react";
import { Checkbox } from "../../../common/Checkbox";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { Select } from "../../../common/Select";
import { StaleNotice } from "../../../common/StaleNotice";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { StaleError } from "../../../shared/stale";
import { type Progress, progressData, progressSchema, STATUSES } from "../domain";
import { readSale, type SaleDetail, updateProgress } from "../use-cases";
import { errorsOf, FormEnd, useSave } from "../../../common/form";
import type { Saved } from "./saved";
import { Nothing } from "./Nothing";
import { DueDates, duesOf, OrderFields, orderOf, typedDues, typedOrder } from "./OrderFields";
import { ProgressValue } from "./ProgressValue";

/** Flat, so that after a stale save each field is brought up to date on its own. */
const typed = (p: Progress) => ({ status: p.status, ...typedOrder(p), dues: typedDues(p.dueDates), note: p.note });
/** Without the keys of the rows, which only React needs. */
const same = (value: unknown) => JSON.stringify(value, (k, v) => (k === "key" ? undefined : v));

export function ProgressForm({ database, sale, voided, onDirty, onSaved, onRead, onCancel }: {
  database: Database;
  sale: SaleDetail["sale"];
  /** Some charge of the sale was voided. */
  voided: boolean;
  onDirty: (dirty: boolean) => void;
  onSaved: Saved;
  /** The stored data turned out to be other than the screen's. */
  onRead: () => Promise<void>;
  onCancel: () => void;
}) {
  // As it was when the form opened: what the save is checked against.
  const [opened, setOpened] = useState(sale.progress);
  const [draft, setDraft] = useState(() => typed(sale.progress));
  const [stale, setStale] = useState<{ message: string; now: Progress }>();
  const [confirmDues, setConfirmDues] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, same(draft) !== same(typed(opened)) || confirmDues, onDirty);

  if (opened.cancelled) return <Nothing title="Cambiar avance" text="Esta venta está cancelada." onBack={onCancel} />;

  const set = (change: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...change }));

  function save() {
    const data = { ...orderOf(draft), status: draft.status, dueDates: duesOf(draft.dues), note: draft.note };
    const found = errorsOf(progressSchema.safeParse(data).error);
    if (Object.keys(found).length) return setErrors(found);
    setStale(undefined);
    void run(async () => {
      await updateProgress(database, sale.id, opened, data, today(), confirmDues);
      notify("Avance guardado");
      await onSaved(sale.id, () => alive.current);
    }, async (e) => {
      if (!(e instanceof StaleError)) return false;
      const now = await readSale(database, sale.id, today()).then((r) => r.sale.progress, () => undefined);
      if (!now) return false;
      // What was typed stays; what was not touched takes what is stored now, so saving again does not undo it.
      const before = typed(opened), next = typed(now);
      setDraft((d) => Object.fromEntries(Object.entries(d).map(([k, v]) =>
        [k, same(v) === same(before[k as keyof typeof d]) ? next[k as keyof typeof d] : v])) as typeof d);
      setOpened(now);
      setStale({ message: e.message, now });
      await onRead();
      return true;
    });
  }

  return (
    <Form ref={form} className="sale-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>Cambiar avance</h1>
      <p className="sale-of"><b>Venta {sale.folio}</b><span>Debe {pesos(sale.owed)}</span></p>
      <div className="ui-field">
        <span className="label" aria-hidden="true">Estado</span>
        <Select label="Estado" value={draft.status} options={STATUSES.map((s) => ({ value: s, label: s }))}
          onValueChange={(v) => { set({ status: v as Progress["status"] }); clear(); }} />
      </div>
      <OrderFields prefix="" value={draft} onChange={set} />
      <Field name="note" label="Nota del pedido" autoComplete="off" value={draft.note} onChange={(e) => set({ note: e.target.value })} />
      <DueDates prefix="" value={draft.dues} onChange={(dues) => { set({ dues }); clear(); }} />
      {voided && draft.dues.length > 0 && (
        <Checkbox label={`Estas fechas son sobre lo que se debe hoy: ${pesos(sale.owed)}`} checked={confirmDues} onChange={(e) => { setConfirmDues(e.target.checked); clear(); }} />
      )}
      {stale && (
        <StaleNotice message={stale.message}>
          <ProgressValue value={progressData(stale.now)} />
        </StaleNotice>
      )}
      <FormEnd errors={errors} failed={failed} saving={saving} label="Guardar cambios" onCancel={onCancel} />
    </Form>
  );
}
