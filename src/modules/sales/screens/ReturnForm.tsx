/** What comes back of a sale and how much is credited for it. */
import { Form } from "@base-ui/react/form";
import { useRef, useState } from "react";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos, typedPesos } from "../../../shared/money";
import { units } from "../../../shared/validation";
import { returnable, returnSchema, suggestedCredit } from "../domain";
import { addReturn, type SaleDetail } from "../use-cases";
import { cents, errorsOf, FormEnd, useSave } from "../../../common/form";
import type { Saved } from "./saved";
import { Nothing } from "./Nothing";

export function ReturnForm({ database, detail, onDirty, onSaved, onCancel }: {
  database: Database;
  detail: SaleDetail;
  onDirty: (dirty: boolean) => void;
  onSaved: Saved;
  onCancel: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [{ sale, returns }] = useState(detail);
  const [products] = useState(() => [...returnable(sale.lines, returns)].filter(([, left]) => left > 0));
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  /** Null while the suggestion is followed. */
  const [typedCredit, setTypedCredit] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const dirty = Object.values(quantities).some(Boolean) || typedCredit !== null || reason !== "";
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, dirty, onDirty);
  const left = sale.total - sale.returned;

  if (sale.progress.cancelled || (!left && !products.length))
    return <Nothing title="Devolución" text={sale.progress.cancelled ? "Esta venta está cancelada." : "Ya no queda nada por devolver."} onBack={onCancel} />;

  const picked = products.map(([productId]) => ({ productId, quantity: units(quantities[productId] ?? "") || 0 }));
  const suggested = suggestedCredit(sale.lines, returns, picked, left);
  const credit = typedCredit ?? (suggested ? typedPesos(suggested) : "");

  function save() {
    const draft = {
      id, saleId: sale.id, credited: cents(credit) ?? 0, reason, seen: returns.map((r) => r.id),
      products: products.flatMap(([productId]) => {
        const typed = quantities[productId]?.trim();
        return typed && typed !== "0" ? [{ productId, quantity: units(typed) }] : [];
      }),
    };
    const found = errorsOf(returnSchema(today()).safeParse(draft).error);
    products.forEach(([productId, most]) => {
      const typed = quantities[productId]?.trim();
      if (!typed || typed === "0") return;
      if (Number.isNaN(units(typed))) found[`quantity.${productId}`] = "Escribe un número entero";
      else if (units(typed) > most) found[`quantity.${productId}`] = `Solo quedan ${most} por devolver`;
    });
    if (!found.credited && draft.credited > left) found.credited = `Es más de lo que queda de la venta: ${pesos(left)}`;
    if (Object.keys(found).length) return setErrors(found);
    void run(async () => {
      await addReturn(database, draft, today());
      notify("Devolución guardada");
      await onSaved(sale.id, () => alive.current);
    });
  }

  return (
    <Form ref={form} className="sale-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>Devolución</h1>
      <p className="sale-of"><b>Venta {sale.folio}</b><span>Total {pesos(sale.total)}</span></p>
      {products.map(([productId, most]) => (
        <Field key={productId} name={`quantity.${productId}`} label={`¿Cuántos regresan de ${sale.lines.find((l) => l.productId === productId)!.description}?`}
          hint={`Quedan ${most} por devolver. Regresan al inventario.`} inputMode="numeric" autoComplete="off"
          value={quantities[productId] ?? ""} onChange={(e) => setQuantities({ ...quantities, [productId]: e.target.value })} />
      ))}
      <Field name="credited" label="Abono en pesos" hint={`Lo que se le descuenta de la venta.${sale.discount ? " La venta tuvo descuento: revísalo." : ""}`}
        inputMode="decimal" autoComplete="off" value={credit} onChange={(e) => setTypedCredit(e.target.value)} />
      <Field name="reason" label="Motivo" autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
      <FormEnd errors={errors} failed={failed} saving={saving} label="Guardar devolución" onCancel={onCancel} />
    </Form>
  );
}
