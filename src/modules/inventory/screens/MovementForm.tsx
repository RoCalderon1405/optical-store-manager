/** An entry, an exit or a count of one product. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../../common/Button";
import { today } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import { Field } from "../../../common/Field";
import { notify } from "../../../common/Toast";
import { useFocusFirstError } from "../../../common/useFocusFirstError";
import type { Database } from "../../../core/database/connection";
import { parsePesos, pesos } from "../../../shared/money";
import { units } from "../../../shared/validation";
import { type MovementDraft, NotEnoughStockError } from "../domain";
import { recordMovement, type StockedProduct } from "../use-cases";
import { signed } from "./ProductRecord";

const KINDS = [["Entrada", "¿Cuántos entran?"], ["Salida", "¿Cuántos salen?"], ["Ajuste", "¿Cuántos hay?"]] as const;

export function MovementForm({ database, product, initialKind, onDirty, onSaved, onCancel }: {
  database: Database;
  product: StockedProduct;
  initialKind: MovementDraft["kind"];
  onDirty: (dirty: boolean) => void;
  onSaved: (productId: string, stillOpen: () => boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const [opened] = useState(today);
  const [kind, setKind] = useState(initialKind);
  const [draft, setDraft] = useState({ quantity: "", unitCost: "", date: opened, reason: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The stock that an exit is larger than, while it is asked about. */
  const [short, setShort] = useState<number>();
  const busy = useRef(false);
  const alive = useRef(true);
  const form = useRef<HTMLFormElement>(null);
  useFocusFirstError(form, errors);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const dirty = !!(draft.quantity || draft.unitCost || draft.reason) || draft.date !== opened;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const bind = (key: keyof typeof draft) => ({
    name: key,
    value: draft[key],
    autoComplete: "off",
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const { value } = e.target;
      setDraft((d) => ({ ...d, [key]: value }));
      setFailed(false);
    },
  });

  const quantity = units(draft.quantity);
  const unitCost = kind === "Entrada" && draft.unitCost.trim() ? parsePesos(draft.unitCost) ?? NaN : null;
  const difference = kind === "Ajuste" && Number.isSafeInteger(quantity) ? quantity - product.stock : undefined;

  async function save(allowNegative = false) {
    // A second tap must not record it twice.
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailed(false);
    setErrors({});
    try {
      const movement = await recordMovement(database, { productId: product.id, kind, quantity, date: draft.date, unitCost, reason: draft.reason }, today(), allowNegative);
      notify(movement ? "Movimiento guardado" : "No había diferencia: no se registró nada.");
      await onSaved(product.id, () => alive.current);
      return;
    } catch (e) {
      if (e instanceof NotEnoughStockError) setShort(e.stock);
      else {
        setShort(undefined);
        // Reversed so that the first message of each field is the one that stays.
        if (e instanceof z.ZodError) setErrors(Object.fromEntries(e.issues.map((i) => [String(i.path[0]), i.message]).reverse()));
        else setFailed(true);
      }
    }
    busy.current = false;
    setSaving(false);
  }

  return (
    <Form ref={form} className="movement-form" errors={errors} onFormSubmit={() => save()}>
      <h1 tabIndex={-1}>Registrar movimiento</h1>
      <p className="movement-of"><b>{product.description}</b><span>Existencia: {product.stock}</span></p>
      <fieldset className="kinds">
        <legend className="sr-only">Tipo de movimiento</legend>
        {KINDS.map(([name]) => (
          <label key={name}>
            <input type="radio" name="kind" checked={kind === name} onChange={() => { setKind(name); setErrors({}); setFailed(false); }} />
            <span>{name}</span>
          </label>
        ))}
      </fieldset>
      <Field {...bind("quantity")} label={KINDS.find(([name]) => name === kind)![1]} inputMode="numeric" />
      <p role="status" className="difference">
        {difference === undefined || saving ? "" : difference ? `Se registrará una diferencia de ${signed(difference)}.` : "Sin diferencia: no se registrará nada."}
      </p>
      {kind === "Entrada" && (
        <>
          <Field {...bind("unitCost")} label="Costo por pieza en pesos (opcional)" inputMode="decimal" />
          <p role="status" className="ui-hint">
            {unitCost !== null && !Number.isNaN(unitCost) && unitCost !== product.cost &&
              `El costo del producto (${product.cost === null ? "sin dato" : pesos(product.cost)}) no cambia solo. Si cambió, corrígelo en «Editar».`}
          </p>
        </>
      )}
      <Field {...bind("date")} label="Fecha" type="date" max={opened} />
      <Field {...bind("reason")} label={kind === "Entrada" ? "Motivo (opcional)" : "Motivo"} />
      {failed && <p role="alert" className="ui-error mt-4">No se pudo guardar y no se cambió nada. Vuelve a intentar.</p>}
      <div className="form-actions">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button type="submit" variant="solid" disabled={saving}>{saving ? "Guardando…" : `Guardar ${kind.toLowerCase()}`}</Button>
      </div>
      <Dialog open={short !== undefined} onClose={() => { if (!busy.current) setShort(undefined); }} title="¿Sacar más de lo que hay?">
        {short !== undefined && (
          <>
            <p className="mt-3">Hay <b>{short}</b> en existencia y vas a sacar <b>{quantity}</b>. Quedará en <b>{signed(short - quantity)}</b>.</p>
            <div className="form-actions">
              <Button onClick={() => setShort(undefined)} disabled={saving}>Cancelar</Button>
              <Button variant="solid" onClick={() => void save(true)} disabled={saving}>Registrar salida</Button>
            </div>
          </>
        )}
      </Dialog>
    </Form>
  );
}
