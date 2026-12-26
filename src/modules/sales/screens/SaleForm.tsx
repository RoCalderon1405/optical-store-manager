/** A new sale or a warranty of one, on a page, quick to fill at the counter. */
import { Form } from "@base-ui/react/form";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos, typedPesos } from "../../../shared/money";
import { showPhone, units } from "../../../shared/validation";
import { searchProducts } from "../../inventory/domain";
import { listProducts, type StockedProduct } from "../../inventory/use-cases";
import { type Patient, searchPatients } from "../../patients/domain";
import { checkDueDates, type Method, type SaleDraft, SaleError, saleSchema, totalOf } from "../domain";
import { createSale, NotEnoughSaleStockError, type SaleDetail } from "../use-cases";
import { cents, errorsOf, FormEnd, useSave } from "../../../common/form";
import type { Saved } from "./saved";
import { MethodSelect } from "../../../common/MethodSelect";
import { BLANK_ORDER, DueDates, duesOf, OrderFields, orderOf, type TypedDue, type TypedOrder } from "./OrderFields";

type TypedLine = { key: string; productId: string | null; description: string; quantity: string; unitPrice: string; unitCost: string };

/** What is not in the inventory: the button and the description it starts with. */
const OUTSIDE = [["Armazón del cliente", "Armazón del cliente"], ["Solo micas", "Solo micas"], ["Otro", ""]] as const;
const SHOWN = 8;

/** Enter in a search adds what was found first; it must not save the sale. */
const onEnter = (action: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  action();
};

function PatientPicker({ patients, value, onChange }: { patients: Patient[]; value: string | null; onChange: (id: string | null) => void }) {
  const [q, setQ] = useState("");
  const patient = patients.find((p) => p.id === value);
  const found = q.trim() ? searchPatients(q, patients).slice(0, SHOWN) : [];
  const pick = (id: string | null) => { onChange(id); setQ(""); };
  return (
    <section aria-labelledby="sale-patient">
      <h2 id="sale-patient">Paciente (opcional)</h2>
      {value !== null ? (
        <div className="picked">
          <b>{patient?.name ?? "Paciente"}</b>
          <Button variant="text" aria-label="Quitar paciente" onClick={() => pick(null)}>Quitar</Button>
        </div>
      ) : (
        <>
          <input type="search" className="ui-input" aria-label="Buscar paciente" placeholder="Nombre o teléfono…" autoComplete="off" spellCheck={false}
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
          <p role="status" className="ui-hint">{q.trim() && !found.length ? "Nadie coincide. Regístralo en «Pacientes» o vende sin paciente." : ""}</p>
        </>
      )}
    </section>
  );
}

export function SaleForm({ database, version, patients, patientId: preset, original, onDirty, onSaved, onCancel }: {
  database: Database;
  version: number;
  patients: Patient[];
  /** The patient it starts with. */
  patientId: string | null;
  /** The sale this is a warranty of. */
  original?: SaleDetail["sale"];
  onDirty: (dirty: boolean) => void;
  onSaved: Saved;
  onCancel: () => void;
}) {
  // Created once, so that saving again cannot sell twice.
  const [id] = useState(() => crypto.randomUUID());
  const warranty = !!original;
  const [patientId, setPatientId] = useState(preset);
  const [lines, setLines] = useState<TypedLine[]>([]);
  const [discount, setDiscount] = useState("");
  const [note, setNote] = useState("");
  const [order, setOrder] = useState<TypedOrder>(BLANK_ORDER);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<Method>("Efectivo");
  const [dues, setDues] = useState<TypedDue[]>([]);
  const [details, setDetails] = useState(false);
  const [q, setQ] = useState("");
  const [products, setProducts] = useState<StockedProduct[]>();
  const [unread, setUnread] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const load = useCallback(() => listProducts(database).then((r) => { setProducts(r.products); setUnread(false); }, () => setUnread(true)), [database]);
  useEffect(() => { void load(); }, [load, version]);

  const dirty = patientId !== preset || lines.length > 0 || dues.length > 0 || !!(discount || note || paid) || Object.values(order).some(Boolean);
  const { errors, setErrors, failed, saving, alive, clear, run } = useSave(form, dirty, onDirty);
  /** For what changes without typing in a field. */
  const change = (next: TypedLine[]) => { setLines(next); clear(); };

  const byId = new Map((products ?? []).map((p) => [p.id, p]));
  const found = q.trim() ? searchProducts(q, (products ?? []).filter((p) => p.active)).slice(0, SHOWN) : [];
  const add = (p: StockedProduct) => {
    const same = lines.find((l) => l.productId === p.id);
    change(same
      ? lines.map((l) => (l === same ? { ...l, quantity: String((units(l.quantity) || 0) + 1) } : l))
      : [...lines, { key: crypto.randomUUID(), productId: p.id, description: p.description, quantity: "1", unitPrice: p.price === null ? "" : typedPesos(p.price), unitCost: "" }]);
    setQ("");
  };
  const addOutside = (description: string) =>
    change([...lines, { key: crypto.randomUUID(), productId: null, description, quantity: "1", unitPrice: "", unitCost: "" }]);
  const set = (key: string, value: Partial<TypedLine>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...value } : l)));

  /** What cannot be read yet counts as zero while it is typed. */
  const priced = lines.map((l) => ({ quantity: units(l.quantity) || 0, unitPrice: warranty ? 0 : cents(l.unitPrice) || 0 }));
  const total = totalOf({ lines: priced, discount: cents(discount) || 0 });
  const remains = total - (cents(paid) || 0);

  const draft = (): SaleDraft => ({
    id,
    patientId,
    lines: lines.map((l) => ({
      productId: l.productId,
      description: l.description,
      quantity: units(l.quantity),
      unitPrice: warranty ? null : cents(l.unitPrice),
      unitCost: l.productId === null ? cents(l.unitCost) : null,
    })),
    discount: warranty ? 0 : cents(discount) ?? 0,
    note,
    warrantyOf: original?.id ?? null,
    progress: { ...orderOf(order), dueDates: duesOf(dues) },
    ...(!warranty && paid.trim() && { payment: { cents: cents(paid)!, method } }),
  });

  /** Every problem at once, at its field; the use case checks them again. */
  function check(data: SaleDraft) {
    const result = errorsOf(saleSchema(today()).safeParse(data).error);
    lines.forEach((line, i) => {
      if (line.productId === null && !line.description.trim()) result[`lines.${i}.description`] ??= "Escribe la descripción";
      if (warranty) return;
      const price = data.lines[i]!.unitPrice;
      if (price === null) result[`lines.${i}.unitPrice`] ??= "Escribe el precio";
      else if (price === 0 && byId.get(line.productId ?? "")?.price === null) result[`lines.${i}.unitPrice`] ??= "Escribe un precio mayor que cero";
    });
    if (Object.keys(result).length) return result;
    if (total < 0) result.discount = "El descuento no puede ser mayor que el total";
    else if ((data.payment?.cents ?? 0) > total) result["payment.cents"] = `Es más que el total: ${pesos(total)}`;
    else {
      try {
        checkDueDates(data.progress!.dueDates!, remains);
      } catch (e) {
        result["progress.dueDates.0.cents"] = (e as SaleError).message;
      }
    }
    return result;
  }

  const show = (found: Record<string, string>) => {
    // A field inside the folded details cannot be focused.
    if (Object.keys(found).some((k) => k.startsWith("progress.") && !k.startsWith("progress.dueDates"))) setDetails(true);
    setErrors(found);
  };

  function save() {
    const data = draft();
    const wrong = check(data);
    if (Object.keys(wrong).length) return show(wrong);
    void run(async () => {
      const sale = await createSale(database, data, today());
      notify(warranty ? "Garantía guardada" : "Venta guardada");
      await onSaved(sale.id, () => alive.current);
    }, async (e) => {
      if (!(e instanceof NotEnoughSaleStockError)) return false;
      const i = lines.findIndex((l) => l.productId === e.productId);
      await load();
      setErrors({ [`lines.${i}.quantity`]: e.stock > 0 ? `No alcanza: solo hay ${e.stock} en existencia.` : "No hay existencia de este producto." });
      return true;
    });
  }

  return (
    <Form ref={form} className="sale-form" errors={errors} onFormSubmit={save} onChange={clear}>
      <h1 tabIndex={-1}>{warranty ? "Garantía" : "Nueva venta"}</h1>
      {original && <p className="ui-hint">De la venta {original.folio}. Va sin precio; los productos del inventario sí se descuentan.</p>}

      <PatientPicker patients={patients} value={patientId} onChange={(p) => { setPatientId(p); clear(); }} />

      <section aria-labelledby="sale-lines">
        <h2 id="sale-lines">Artículos</h2>
        {original && (
          <div className="quick" role="group" aria-label="De la venta original">
            {original.lines.map((l, i) => {
              const product = l.productId === null ? undefined : byId.get(l.productId);
              return (
                <Button key={i} disabled={l.productId !== null && !product?.active} onClick={() => (product ? add(product) : addOutside(l.description))}>
                  Agregar: {l.description}
                </Button>
              );
            })}
          </div>
        )}
        <input type="search" className="ui-input" aria-label="Buscar en el inventario" placeholder="Producto o SKU…" autoComplete="off" spellCheck={false}
          value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onEnter(() => { if (found[0]) add(found[0]); })} />
        {found.length > 0 && (
          <ul className="choices" aria-label="Productos encontrados">
            {found.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => add(p)}>
                  <b>{p.description}</b>
                  <span>{p.sku && `SKU ${p.sku} · `}Existencia: {p.stock} · {p.price === null ? "Sin precio" : pesos(p.price)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p role="status" className="ui-hint">{q.trim() && products && !found.length ? "Ningún producto coincide." : ""}</p>
        {unread && <p role="alert" className="ui-error">No se pudo leer el inventario. <Button variant="text" onClick={() => void load()}>Reintentar</Button></p>}
        <div className="quick" role="group" aria-label="Agregar algo que no está en el inventario">
          <span aria-hidden="true">No está en el inventario:</span>
          {OUTSIDE.map(([label, description]) => <Button key={label} onClick={() => addOutside(description)}>{label}</Button>)}
        </div>

        <ul className="lines">
          {lines.map((line, i) => {
            const product = line.productId === null ? undefined : byId.get(line.productId);
            const name = line.description || "artículo";
            return (
              <li key={line.key} aria-label={`Artículo ${i + 1}`}>
                <div className="line-head">
                  {line.productId !== null ? <p><b>{line.description}</b><span>Existencia: {product?.stock ?? "—"}</span></p> : <p><b>Fuera del inventario</b></p>}
                  <Button variant="text" aria-label={`Quitar ${name}`} onClick={() => change(lines.filter((l) => l.key !== line.key))}>Quitar</Button>
                </div>
                {line.productId === null && (
                  <Field name={`lines.${i}.description`} label="Descripción" autoComplete="off" value={line.description} onChange={(e) => set(line.key, { description: e.target.value })} />
                )}
                <div className="line-fields">
                  <Field name={`lines.${i}.quantity`} label="Cantidad" inputMode="numeric" autoComplete="off" value={line.quantity} onChange={(e) => set(line.key, { quantity: e.target.value })} />
                  {!warranty && <Field name={`lines.${i}.unitPrice`} label="Precio c/u" inputMode="decimal" autoComplete="off" value={line.unitPrice} onChange={(e) => set(line.key, { unitPrice: e.target.value })} />}
                  {line.productId === null && <Field name={`lines.${i}.unitCost`} label="Costo (opcional)" inputMode="decimal" autoComplete="off" value={line.unitCost} onChange={(e) => set(line.key, { unitCost: e.target.value })} />}
                </div>
              </li>
            );
          })}
        </ul>
        {errors.lines && <p role="alert" className="ui-error">{errors.lines}</p>}
      </section>

      {!warranty && <Field name="discount" label="Descuento en pesos (opcional)" inputMode="decimal" autoComplete="off" value={discount} onChange={(e) => setDiscount(e.target.value)} />}
      <Field name="note" label="Nota de la venta (opcional)" autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />

      <details className="order" open={details} onToggle={(e) => setDetails(e.currentTarget.open)}>
        <summary>Datos del pedido (opcional)</summary>
        <OrderFields prefix="progress." value={order} onChange={setOrder} />
      </details>

      {!warranty && (
        <section aria-labelledby="sale-payment">
          <h2 id="sale-payment">Primer pago (opcional)</h2>
          <Field name="payment.cents" label="Cantidad en pesos" inputMode="decimal" autoComplete="off" value={paid} onChange={(e) => setPaid(e.target.value)}
            action={<Button disabled={total <= 0} onClick={() => { setPaid(typedPesos(total)); clear(); }}>Paga todo</Button>} />
          <MethodSelect value={method} onChange={(m) => { setMethod(m); clear(); }} />
          <p role="status" className="remains">{remains > 0 ? `Queda a deber ${pesos(remains)}` : ""}</p>
          <DueDates prefix="progress." value={dues} onChange={(next) => { setDues(next); clear(); }} />
        </section>
      )}

      <div className="sale-bar">
        <p className="sale-total"><span>Total</span><b>{pesos(total)}</b></p>
        <FormEnd errors={errors} failed={failed} saving={saving} label={warranty ? "Guardar garantía" : "Guardar venta"} onCancel={onCancel} />
      </div>
    </Form>
  );
}
