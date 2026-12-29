/** Everything about one sale, and what can be done with it. */
import { useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate, today } from "../../../common/dates";
import { Dialog } from "../../../common/Dialog";
import { notify } from "../../../common/Toast";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { StaleError } from "../../../shared/stale";
import type { Store } from "../../store/domain";
import { balanceText, nextStatus, returnable, SaleError, totalOf } from "../domain";
import { reviewReturn, type SaleDetail, updateProgress, voidPayment } from "../use-cases";
import { Documents } from "./Documents";

const MARK = { "En proceso": "Marcar en proceso", "Listo": "Marcar como listo", "Entregado": "Marcar como entregado" } as Record<string, string>;

export function SaleRecord({ database, detail, store, version, patientName, originalFolio, wide, onBack, onChanged, onAction }: {
  database: Database;
  detail: SaleDetail;
  store: Store;
  /** Grows when data came from a backup. */
  version: number;
  patientName?: string;
  originalFolio?: string;
  wide: boolean;
  onBack: () => void;
  onChanged: () => Promise<void>;
  onAction: (action: "avance" | "pago" | "reembolso" | "devolucion" | "cancelar" | "garantia") => void;
}) {
  const { sale, payments, voidedPayments, returns, voided, repeated, warranties, unreadableReturns } = detail;
  const { progress } = sale;
  const cancelled = !!progress.cancelled;
  const next = cancelled ? undefined : nextStatus(progress.status);
  const returning = !cancelled && (sale.total > sale.returned || [...returnable(sale.lines, returns).values()].some(Boolean));
  const [advancing, setAdvancing] = useState(false);
  const [failed, setFailed] = useState("");
  const busy = useRef(false);

  async function advance() {
    if (busy.current || !next) return;
    busy.current = true;
    setAdvancing(true);
    setFailed("");
    try {
      const { status: _, duePaid: __, cancelled: ___, ...rest } = progress;
      await updateProgress(database, sale.id, progress, { ...rest, status: next }, today());
      notify("Avance guardado");
    } catch (e) {
      setFailed(e instanceof StaleError || e instanceof SaleError ? e.message : "No se pudo guardar y no se cambió nada. Vuelve a intentar.");
    }
    await onChanged();
    // Kept a moment: the second tap of a double tap would advance the next step.
    setTimeout(() => { busy.current = false; setAdvancing(false); }, 800);
  }

  /** The return asked about before voiding it. */
  const [voiding, setVoiding] = useState<string>();
  async function review(returnId: string, isRepeated: boolean) {
    if (busy.current) return;
    busy.current = true;
    setAdvancing(true);
    setFailed("");
    try {
      await reviewReturn(database, sale.id, returnId, { voided: isRepeated }, today());
      notify(isRepeated ? "Devolución anulada" : "Guardado: son dos distintas");
    } catch (e) {
      setFailed(e instanceof SaleError ? e.message : "No se pudo guardar y no se cambió nada. Vuelve a intentar.");
    }
    setVoiding(undefined);
    await onChanged();
    busy.current = false;
    setAdvancing(false);
  }

  /** The charge asked about before voiding it. */
  const [wrong, setWrong] = useState<SaleDetail["payments"][number]>();
  async function discard(paymentId: string) {
    if (busy.current) return;
    busy.current = true;
    setAdvancing(true);
    setFailed("");
    try {
      await voidPayment(database, sale.id, paymentId, today());
      notify("Pago anulado");
    } catch (e) {
      setFailed(e instanceof SaleError ? e.message : "No se pudo guardar y no se cambió nada. Vuelve a intentar.");
    }
    setWrong(undefined);
    await onChanged();
    busy.current = false;
    setAdvancing(false);
  }

  const history = [...payments, ...voidedPayments].sort((a, b) => a.date.localeCompare(b.date));
  const description = (productId: string) => sale.lines.find((l) => l.productId === productId)?.description ?? "Producto";
  const details = [
    ["Laboratorio", progress.laboratory],
    ["Costo de laboratorio", progress.laboratoryCost === null ? "" : pesos(progress.laboratoryCost)],
    ["Mica", progress.lens],
    ["Tratamientos", progress.treatments],
    ["Fecha prometida", progress.promisedDate && longDate(progress.promisedDate)],
    ["Nota del pedido", progress.note],
  ].filter(([, value]) => value);

  return (
    <article className="record sale-record">
      {!wide && <Button variant="text" className="back" onClick={onBack}>‹ Volver</Button>}
      <h1 tabIndex={-1}>Venta {sale.folio}</h1>
      <p className="meta">
        <span>{longDate(sale.date)}</span>
        {sale.patientId === null ? <span>Sin paciente</span> : <a className="patient-link" href={`#paciente/${sale.patientId}`}>{patientName ?? "Paciente"}</a>}
      </p>
      {sale.warrantyOf !== null && <p>Es garantía de la <a className="patient-link" href={`#venta/${sale.warrantyOf}`}>venta {originalFolio ?? "original"}</a></p>}

      <div className="sale-state">
        <p><span>Estado</span><b>{sale.status}</b>{progress.cancelled && <small>El {longDate(progress.cancelled.date)}</small>}</p>
        <p><span>Saldo</span><b>{balanceText(sale)}</b></p>
      </div>
      {sale.paid < 0 && <p role="alert" className="ui-warning">Se devolvió más de lo que se pagó: revisa los pagos.</p>}
      {sale.overdue > 0 && <p role="alert" className="ui-warning">Tiene {pesos(sale.overdue)} atrasado.</p>}
      {unreadableReturns > 0 && <p role="alert" className="ui-warning">No se pudo leer alguna devolución de esta venta. Sigue guardada; revisa las existencias.</p>}

      {repeated.length > 0 && <p role="alert" className="ui-warning">Puede que una devolución esté registrada dos veces. Revísala en «Devoluciones».</p>}

      <div className="sale-actions">
        {sale.owed > 0 && <Button variant="solid" onClick={() => onAction("pago")}>Registrar pago</Button>}
        {sale.toRefund > 0 && <Button variant="solid" onClick={() => onAction("reembolso")}>Reembolso</Button>}
        {next && <Button disabled={advancing} onClick={(e) => { if (e.detail < 2) void advance(); }}>{MARK[next]}</Button>}
        {!cancelled && <Button onClick={() => onAction("avance")}>Cambiar avance</Button>}
        {returning && <Button onClick={() => onAction("devolucion")}>Devolución</Button>}
        {!cancelled && <Button onClick={() => onAction("garantia")}>Garantía</Button>}
        {!cancelled && <Button variant="text" onClick={() => onAction("cancelar")}>Cancelar venta</Button>}
      </div>
      {failed && <p role="alert" className="ui-error mt-4">{failed}</p>}

      <section aria-labelledby="sale-articles">
        <h2 id="sale-articles">Artículos</h2>
        <ul>
          {sale.lines.map((line, i) => (
            <li key={i}>
              <div><b>{line.description}</b><span>{line.quantity} × {pesos(line.unitPrice)}</span></div>
              <strong>{pesos(totalOf({ lines: [line], discount: 0 }))}</strong>
            </li>
          ))}
        </ul>
        <dl className="amounts">
          {sale.discount > 0 && <div><dt>Descuento</dt><dd>−{pesos(sale.discount)}</dd></div>}
          <div><dt>Total</dt><dd>{pesos(sale.total)}</dd></div>
          {sale.returned > 0 && <div><dt>Devuelto</dt><dd>{pesos(sale.returned)}</dd></div>}
          <div><dt>Pagado</dt><dd>{pesos(sale.paid)}</dd></div>
          {!cancelled && <div><dt>Debe</dt><dd>{pesos(sale.owed)}</dd></div>}
          {sale.toRefund > 0 && <div><dt>A favor</dt><dd>{pesos(sale.toRefund)}</dd></div>}
        </dl>
        {sale.note && <p className="sale-note">Nota: {sale.note}</p>}
      </section>

      {progress.dueDates.length > 0 && !cancelled && (
        <section aria-labelledby="sale-dues">
          <h2 id="sale-dues">Fechas de pago</h2>
          {sale.owed > 0 && voidedPayments.length > 0 && <p className="ui-warning">Se anuló un pago: comprueba lo atrasado. Si no cuadra, revisa y confirma estas fechas en «Cambiar avance».</p>}
          <ul>
            {progress.dueDates.map((due, i) => <li key={i}><div><b>{longDate(due.date)}</b></div><strong>{pesos(due.cents)}</strong></li>)}
          </ul>
        </section>
      )}

      {details.length > 0 && (
        <section aria-labelledby="sale-order">
          <h2 id="sale-order">Datos del pedido</h2>
          <dl className="amounts">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>
      )}

      <section aria-labelledby="sale-payments">
        <h2 id="sale-payments">Pagos</h2>
        {history.length ? (
          <ul>
            {history.map((p) => (
              <li key={p.id}>
                <div>
                  <b>{p.cents < 0 ? "Reembolso" : "Pago"} · {p.method || "Sin dato"}</b>
                  <span>{longDate(p.date)}</span>
                  {p.fee !== 0 && <span>{p.fee < 0 ? "Comisión devuelta" : "Comisión"}: {pesos(Math.abs(p.fee))}</span>}
                  {voidedPayments.includes(p) && <span>Anulado: no cuenta</span>}
                  {p.cents > 0 && payments.includes(p) && (
                    <div className="mt-2"><Button disabled={advancing} onClick={() => setWrong(p)}>Anular pago</Button></div>
                  )}
                </div>
                <strong>{p.cents < 0 ? "−" : ""}{pesos(Math.abs(p.cents))}</strong>
              </li>
            ))}
          </ul>
        ) : <p>Todavía no hay pagos.</p>}
      </section>

      {returns.length + voided.length > 0 && (
        <section aria-labelledby="sale-returns">
          <h2 id="sale-returns">Devoluciones</h2>
          <ul>
            {[...returns, ...voided].map((r) => (
              <li key={r.id}>
                <div>
                  <b>{longDate(r.date)}</b>
                  {r.products.map((p) => <span key={p.productId}>{p.quantity} × {description(p.productId)}</span>)}
                  <span>Motivo: {r.reason}</span>
                  {voided.includes(r) && <span>Anulada: estaba repetida</span>}
                  {repeated.includes(r.id) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button disabled={advancing} onClick={() => setVoiding(r.id)}>Anular la repetida</Button>
                      <Button disabled={advancing} onClick={() => void review(r.id, false)}>Son dos distintas</Button>
                    </div>
                  )}
                </div>
                <strong>{pesos(r.credited)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      {warranties.length > 0 && (
        <section aria-labelledby="sale-warranties">
          <h2 id="sale-warranties">Garantías</h2>
          <ul>
            {warranties.map((w) => <li key={w.id}><a className="patient-link" href={`#venta/${w.id}`}>Venta {w.folio} · {longDate(w.date)}</a></li>)}
          </ul>
        </section>
      )}

      <Dialog open={!!voiding} onClose={() => { if (!advancing) setVoiding(undefined); }} title="¿Anular la devolución repetida?">
        <p className="mt-3">Dejará de contar en el saldo, el inventario y los cierres. Seguirá visible como anulada. No se puede deshacer.</p>
        <div className="form-actions">
          <Button onClick={() => setVoiding(undefined)} disabled={advancing}>Volver</Button>
          <Button variant="solid" disabled={advancing} onClick={() => void review(voiding!, true)}>Sí, anular</Button>
        </div>
      </Dialog>

      <Dialog open={!!wrong} onClose={() => { if (!advancing) setWrong(undefined); }} title="¿Anular este pago?">
        {wrong && (
          <>
            <p className="mt-3"><b>{pesos(wrong.cents)} · {wrong.method || "Sin dato"} · {longDate(wrong.date)}</b></p>
            <p className="mt-3">
              Dejará de contar en el saldo, la caja y los cierres de su día. Seguirá visible como anulado. No se puede deshacer.{" "}
              {cancelled ? "La venta está cancelada: no podrás registrar otro pago." : "Si el pago sí existió, regístralo de nuevo con la cantidad y la fecha correctas."}{" "}
              Si ya contaste la caja, revísala.
              {!cancelled && progress.dueDates.length > 0 && " Después confirma las fechas de pago en «Cambiar avance»."}
            </p>
            <div className="form-actions">
              <Button onClick={() => setWrong(undefined)} disabled={advancing}>Volver</Button>
              <Button variant="solid" disabled={advancing} onClick={() => void discard(wrong.id)}>Sí, anular</Button>
            </div>
          </>
        )}
      </Dialog>

      <Documents database={database} version={version} detail={detail} store={store} patientName={patientName} originalFolio={originalFolio} />
    </article>
  );
}
