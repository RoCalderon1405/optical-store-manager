/** Cancelling a sale, which is final: what goes back to stock and what is left to refund. */
import { Form } from "@base-ui/react/form";
import { useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { Checkbox } from "../../../common/Checkbox";
import { today } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { StaleError } from "../../../shared/stale";
import { quantities } from "../domain";
import { cancelSale, readSale, type SaleDetail } from "../use-cases";
import { useSave } from "../../../common/form";
import type { Saved } from "./saved";
import { Nothing } from "./Nothing";

export function CancelForm({ database, sale, onDirty, onSaved, onRead, onCancel }: {
  database: Database;
  sale: SaleDetail["sale"];
  onDirty: (dirty: boolean) => void;
  onSaved: Saved;
  onRead: () => Promise<void>;
  onCancel: () => void;
}) {
  const [opened, setOpened] = useState(sale.progress);
  const [sold] = useState(() => [...quantities(sale.lines)]);
  const [restock, setRestock] = useState(() => sold.map(([productId]) => productId));
  const [asking, setAsking] = useState(false);
  const [staleMessage, setStaleMessage] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const { failed, saving, alive, clear, run } = useSave(form, restock.length !== sold.length, onDirty);

  if (opened.cancelled) return <Nothing title="Cancelar venta" text="Esta venta ya está cancelada." onBack={onCancel} />;

  function save() {
    void run(async () => {
      await cancelSale(database, sale.id, opened, { restock }, today());
      notify("Cancelación guardada");
      await onSaved(sale.id, () => alive.current);
    }, async (e) => {
      setAsking(false);
      if (!(e instanceof StaleError)) return false;
      const now = await readSale(database, sale.id, today()).then((r) => r.sale.progress, () => undefined);
      if (!now) return false;
      setOpened(now);
      await onRead();
      // Answered by the next confirmation, against what is stored now.
      setStaleMessage("La venta cambió desde que abriste esta página; no se canceló. Revisa y confirma otra vez.");
      return true;
    });
  }

  return (
    <Form ref={form} className="sale-form" onFormSubmit={() => { clear(); setStaleMessage(""); setAsking(true); }}>
      <h1 tabIndex={-1}>Cancelar venta</h1>
      <p className="sale-of"><b>Venta {sale.folio}</b><span>Total {pesos(sale.total)}</span></p>
      <p className="ui-warning mt-4">Cancelar es definitivo: la venta no se puede recuperar.</p>
      {sold.length > 0 && (
        <fieldset className="restock">
          <legend>¿Qué regresa al inventario?</legend>
          {sold.map(([productId, quantity]) => (
            <Checkbox key={productId} label={`${quantity} × ${sale.lines.find((l) => l.productId === productId)!.description}`} checked={restock.includes(productId)}
              onChange={(e) => setRestock(e.target.checked ? [...restock, productId] : restock.filter((p) => p !== productId))} />
          ))}
        </fieldset>
      )}
      <p className="refund-note">{sale.paid > 0 ? <>Quedará por reembolsar: <b>{pesos(sale.paid)}</b></> : "No hay dinero que reembolsar."}</p>
      {(failed || staleMessage) && <p role="alert" className="ui-error mt-4">{failed || staleMessage}</p>}
      <div className="form-actions">
        <Button onClick={onCancel}>No cancelar</Button>
        <Button type="submit" variant="solid">Cancelar venta</Button>
      </div>
      <Dialog open={asking} onClose={() => { if (!saving) setAsking(false); }} title="¿Cancelar la venta?">
        <p className="mt-3">
          Venta <b>{sale.folio}</b>.{sale.paid > 0 && <> Hay que reembolsar <b>{pesos(sale.paid)}</b>.</>} No se puede deshacer.
        </p>
        <div className="form-actions">
          <Button onClick={() => setAsking(false)} disabled={saving}>Volver</Button>
          <Button variant="solid" onClick={save} disabled={saving}>{saving ? "Guardando…" : "Sí, cancelar"}</Button>
        </div>
      </Dialog>
    </Form>
  );
}
