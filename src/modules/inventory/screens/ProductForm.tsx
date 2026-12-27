/** Creating and editing a product. A page and not a dialog, so that Escape and back do not discard what was typed. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../../common/Button";
import { Checkbox } from "../../../common/Checkbox";
import { today } from "../../../common/dates";
import { Field } from "../../../common/Field";
import { StaleNotice } from "../../../common/StaleNotice";
import { notify } from "../../../common/Toast";
import { useFocusFirstError } from "../../../common/useFocusFirstError";
import type { Database } from "../../../core/database/connection";
import { parsePesos, typedPesos } from "../../../shared/money";
import { StaleError } from "../../../shared/stale";
import { units } from "../../../shared/validation";
import { initialStockSchema, type Product, type ProductDraft, productSchema, RepeatedSkuError } from "../domain";
import { createProduct, listProducts, updateProduct } from "../use-cases";
import { productRows } from "./ProductValue";

/** As it is in the fields. */
type Typed = { sku: string; category: string; description: string; model: string; cost: string; price: string; minimum: string; active: boolean };

const BLANK: Typed = { sku: "", category: "", description: "", model: "", cost: "", price: "", minimum: "0", active: true };
const typed = ({ sku, category, description, model, cost, price, minimum, active }: ProductDraft): Typed =>
  ({ sku, category, description, model, cost: cost === null ? "" : typedPesos(cost), price: price === null ? "" : typedPesos(price), minimum: String(minimum), active });
/** What cannot be read as money or a number goes as NaN, which the rules refuse at its field. */
const draftOf = (t: Typed): ProductDraft => ({
  ...t,
  cost: t.cost.trim() ? parsePesos(t.cost) ?? NaN : null,
  price: t.price.trim() ? parsePesos(t.price) ?? NaN : null,
  minimum: t.minimum.trim() ? units(t.minimum) : 0,
});

export function ProductForm({ database, product, list, onDirty, onSaved, onRead, onCancel }: {
  database: Database;
  /** Absent when creating. */
  product?: Product;
  list: Product[];
  onDirty: (dirty: boolean) => void;
  onSaved: (productId: string, stillOpen: () => boolean) => Promise<void>;
  /** The stored data turned out to be other than the list's. */
  onRead: () => Promise<void>;
  onCancel: () => void;
}) {
  // As it was when the form opened: what the save is checked against.
  const [opened, setOpened] = useState(product);
  const [draft, setDraft] = useState<Typed>(() => (product ? typed(product) : BLANK));
  const [initial, setInitial] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState<{ message: string; changes: (readonly [string, string | number])[] }>();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstError(form, errors);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const dirty = JSON.stringify(draft) !== JSON.stringify(opened ? typed(opened) : BLANK) || initial !== "";
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const categories = [...new Set(list.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

  const set = (key: keyof Typed, value: string | boolean) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setFailed(false);
  };
  const bind = (key: Exclude<keyof Typed, "active">) => ({
    name: key,
    value: draft[key],
    autoComplete: "off",
    onChange: (e: ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
  });

  /** Every field's problem at once; the use case checks them again. */
  function check(data: ProductDraft) {
    const found: Record<string, string> = {};
    const result = productSchema.safeParse(data);
    // Reversed so that the first message of each field is the one that stays.
    for (const issue of [...(result.error?.issues ?? [])].reverse()) found[String(issue.path[0])] = issue.message;
    const stock = opened ? undefined : initialStockSchema.safeParse(initial.trim() ? units(initial) : 0).error;
    if (stock) found.initial = stock.issues[0]!.message;
    return found;
  }

  async function save() {
    if (busy.current) return;
    setFailed(false);
    setStale(undefined);
    const data = draftOf(draft);
    const found = check(data);
    setErrors(found);
    if (Object.keys(found).length) return;
    busy.current = true;
    setSaving(true);
    try {
      const saved = opened
        ? await updateProduct(database, opened.id, opened, data)
        : await createProduct(database, data, today(), initial.trim() ? units(initial) : 0);
      notify(opened ? "Cambios guardados" : "Producto guardado");
      await onSaved(saved.id, () => alive.current);
      return;
    } catch (e) {
      if (e instanceof RepeatedSkuError) setErrors({ sku: e.message });
      else if (e instanceof z.ZodError) setErrors(Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]).reverse()));
      else if (e instanceof StaleError && opened) await reread(opened, e.message);
      else setFailed(true);
    }
    busy.current = false;
    setSaving(false);
  }

  /** What was typed stays; what was not touched takes what is stored now, so saving again does not undo it. */
  async function reread(before: Product, message: string) {
    const now = await listProducts(database).then((r) => r.products.find((p) => p.id === before.id), () => undefined);
    if (!now) return setFailed(true);
    const old = typed(before);
    const next = typed(now);
    setDraft((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v === old[k as keyof Typed] ? next[k as keyof Typed] : v])) as Typed);
    setOpened(now);
    const was = productRows(before);
    setStale({ message, changes: productRows(now).filter(([, shown], i) => shown !== was[i]![1]) });
    await onRead();
  }

  return (
    <Form ref={form} className="product-form" errors={errors} onFormSubmit={save}>
      <h1 tabIndex={-1}>{opened ? "Editar producto" : "Nuevo producto"}</h1>
      <Field {...bind("description")} label="Descripción" />
      <Field {...bind("sku")} label="SKU (opcional)" hint="Tu clave para este producto" autoCapitalize="characters" spellCheck={false} />
      <Field {...bind("category")} label="Categoría (opcional)" list="product-categories" />
      <datalist id="product-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      <Field {...bind("model")} label="Modelo (opcional)" />
      <Field {...bind("cost")} label="Costo en pesos" hint="Déjalo vacío si no lo sabes" inputMode="decimal" />
      <Field {...bind("price")} label="Precio en pesos" hint="Déjalo vacío si no lo sabes. Por ejemplo: 1,250.50" inputMode="decimal" />
      <Field {...bind("minimum")} label="Existencia mínima" hint="0 = sin aviso" inputMode="numeric" />
      {!opened && (
        <Field name="initial" label="Existencia inicial (opcional)" hint="Cuántos tienes hoy" inputMode="numeric" autoComplete="off"
          value={initial} onChange={(e) => { setInitial(e.target.value); setFailed(false); }} />
      )}
      {opened && (
        <div className="mt-4">
          <Checkbox label="Activo. Desmárcalo para desactivarlo: no se borra." checked={draft.active} onChange={(e) => set("active", e.target.checked)} />
        </div>
      )}
      {failed && <p role="alert" className="ui-error mt-4">No se pudo guardar y no se cambió nada. Vuelve a intentar.</p>}
      {stale && (
        <StaleNotice message={stale.message}>
          <ul>{stale.changes.map(([label, shown]) => <li key={label}>{label}: <b>{shown}</b></li>)}</ul>
        </StaleNotice>
      )}
      <div className="form-actions">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button type="submit" variant="solid" disabled={saving}>{saving ? "Guardando…" : opened ? "Guardar cambios" : "Guardar producto"}</Button>
      </div>
    </Form>
  );
}
