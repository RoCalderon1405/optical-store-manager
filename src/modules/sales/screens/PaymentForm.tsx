/** A charge, or a refund of what there is in favour of the customer. */
import { Form } from "@base-ui/react/form";
import { useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos, typedPesos } from "../../../shared/money";
import { type Method, netFee, paymentSchema } from "../domain";
import { addPayment, refund, type SaleDetail } from "../use-cases";
import { cents, errorsOf, FormEnd, useSave } from "../../../common/form";
import type { Saved } from "./saved";
import { MethodSelect } from "../../../common/MethodSelect";
import { Nothing } from "./Nothing";

export function PaymentForm({ database, sale, payments, refunding, onDirty, onSaved, onCancel }: {
  database: Database;
  sale: SaleDetail["sale"];
  payments: SaleDetail["payments"];
  refunding: boolean;
  onDirty: (dirty: boolean) => void;
  onSaved: Saved;
  onCancel: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  // As it was when the form opened: saving changes it, and the form is still here while it leaves.
  const [opened] = useState(sale);
  const [charged] = useState(() => netFee(payments));
  const limit = refunding ? opened.toRefund : opened.owed;
  const [suggested] = useState(() => (limit ? typedPesos(limit) : ""));
  const [amount, setAmount] = useState(suggested);
  const [fee, setFee] = useState("");
  const [method, setMethod] = useState<Method>("Efectivo");
  /** Untouched is the day it is saved. */
  const [date, setDate] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, amount !== suggested || fee !== "" || method !== "Efectivo" || date !== undefined, onDirty);
  const title = refunding ? "Registrar reembolso" : "Registrar pago";

  if (!limit) return <Nothing title={title} text={refunding ? "No hay nada a favor que reembolsar." : "Esta venta no debe nada."} onBack={onCancel} />;

  function save() {
    const draft = { id, saleId: opened.id, cents: cents(amount) ?? NaN, method, date: refunding ? undefined : date, feeReturned: refunding ? (cents(fee) ?? 0) : undefined };
    const found = errorsOf(paymentSchema(today()).safeParse(draft).error);
    if (!found.cents && draft.cents > limit) found.cents = refunding ? `Solo hay ${pesos(limit)} a favor` : `Es más de lo que se debe: ${pesos(limit)}`;
    if (!found.feeReturned && (draft.feeReturned ?? 0) > draft.cents) found.feeReturned = "No puede ser mayor que el reembolso";
    if (!found.feeReturned && (draft.feeReturned ?? 0) > charged) found.feeReturned = `No puede ser mayor que la comisión cobrada: ${pesos(charged)}`;
    // An emptied field is not "today": it would look like no date and be saved in today's cash.
    if (!refunding && date === "") found.date = "Escribe la fecha de pago";
    if (Object.keys(found).length) return setErrors(found);
    void run(async () => {
      await (refunding ? refund : addPayment)(database, draft, today());
      notify(refunding ? "Reembolso guardado" : "Pago guardado");
      await onSaved(opened.id, () => alive.current);
    });
  }

  return (
    <Form ref={form} className="sale-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>{title}</h1>
      <p className="sale-of"><b>Venta {opened.folio}</b><span>{refunding ? "A favor" : "Debe"} {pesos(limit)}</span></p>
      {opened.overdue > 0 && !refunding && (
        <Button className="mt-4" onClick={() => { setAmount(typedPesos(opened.overdue)); clear(); }}>Cobrar solo lo atrasado: {pesos(opened.overdue)}</Button>
      )}
      <Field name="cents" label="Cantidad en pesos" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <MethodSelect value={method} onChange={(m) => { setMethod(m); clear(); }} />
      {!refunding && <Field name="date" label="Fecha de pago" type="date" hint={date && date < opened.date ? "Es anterior a la venta: revisa el día." : undefined} value={date ?? today()} onChange={(e) => { setDate(e.target.value); clear(); }} />}
      {refunding && (
        <Field name="feeReturned" label="Comisión que te devuelven (opcional)" hint="Solo si la terminal o el banco te regresan su comisión." inputMode="decimal" autoComplete="off"
          value={fee} onChange={(e) => setFee(e.target.value)} />
      )}
      <FormEnd errors={errors} failed={failed} saving={saving} label={refunding ? "Guardar reembolso" : "Guardar pago"} onCancel={onCancel} />
    </Form>
  );
}
