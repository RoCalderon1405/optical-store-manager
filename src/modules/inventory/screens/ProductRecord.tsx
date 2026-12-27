import { useEffect, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate } from "../../../common/dates";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import type { Movement, MovementDraft } from "../domain";
import { readProduct, type StockedProduct } from "../use-cases";

/** In words, not only in color. */
export function StockNote({ product: { active, stock, low } }: { product: StockedProduct }) {
  const text = !active ? "Desactivado" : stock < 0 ? "Existencia negativa" : low ? "Existencia baja" : "";
  return text ? <span className={active ? "stock-note alert" : "stock-note"}>{text}</span> : null;
}

/** With its sign, and a true minus. */
export const signed = (quantity: number) => (quantity > 0 ? `+${quantity}` : `−${Math.abs(quantity)}`);

const PAGE = 100;

export function ProductRecord({ database, version, product: p, wide, onBack, onEdit, onMove }: {
  database: Database;
  version: number;
  product: StockedProduct;
  wide: boolean;
  onBack: () => void;
  onEdit: () => void;
  onMove: (kind: MovementDraft["kind"]) => void;
}) {
  // Remounted for each product, so one's movements are never drawn under another's name.
  const [history, setHistory] = useState<{ movements: Movement[]; unreadable: number } | "failed">();
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    readProduct(database, p.id).then(setHistory, () => setHistory("failed"));
  }, [database, p.id, attempt, version]);
  const read = history === "failed" ? undefined : history;

  return (
    <article className="record">
      {!wide && <Button variant="text" className="back" onClick={onBack}>‹ Volver</Button>}
      <h1 tabIndex={-1}>{p.description}</h1>
      <p className="meta">
        <span>{p.sku ? `SKU ${p.sku}` : "Sin SKU"}</span>
        {p.category && <span>{p.category}</span>}
        {p.model && <span>Modelo {p.model}</span>}
      </p>
      {!p.active && <p className="ui-warning">Está desactivado: no aparece en la lista. Actívalo en «Editar».</p>}
      <div className="stock">
        <p className="stock-count">
          <span>Existencia</span>
          <b>{p.stock}</b>
          {p.active && <StockNote product={p} />}
        </p>
        <dl>
          <div><dt>Precio</dt><dd>{p.price === null ? "Sin precio" : pesos(p.price)}</dd></div>
          <div><dt>Costo</dt><dd>{p.cost === null ? "Sin dato" : pesos(p.cost)}</dd></div>
          <div><dt>Existencia mínima</dt><dd>{p.minimum || "Sin aviso"}</dd></div>
        </dl>
      </div>
      <div className="actions">
        <Button variant="solid" onClick={() => onMove("Entrada")}>Entrada</Button>
        <Button onClick={() => onMove("Salida")}>Salida</Button>
        <Button onClick={() => onMove("Ajuste")}>Ajuste</Button>
        <Button onClick={onEdit}>Editar</Button>
      </div>
      <section className="movements" aria-labelledby="movements-title">
        <h2 id="movements-title">Movimientos</h2>
        {!!read?.unreadable && (
          <p role="alert" className="ui-warning">
            {read.unreadable === 1 ? "No se pudo mostrar un movimiento. Sigue guardado y sí cuenta en la existencia."
              : `No se pudieron mostrar ${read.unreadable} movimientos. Siguen guardados y sí cuentan en la existencia.`}
          </p>
        )}
        {history === "failed" ? (
          <>
            <p role="alert">No se pudieron leer los movimientos.</p>
            <Button className="mt-4" onClick={() => { setHistory(undefined); setAttempt((n) => n + 1); }}>Reintentar</Button>
          </>
        ) : !read ? <p role="status">Cargando…</p> : read.movements.length ? (
          <ul>
            {read.movements.slice(0, limit).map((m) => (
              <li key={m.id}>
                <div>
                  <b>{m.kind === "Inicial" ? "Existencia inicial" : m.kind}</b>
                  <span>{longDate(m.date)}</span>
                  {m.reason && <span>Motivo: {m.reason}</span>}
                  {m.unitCost !== null && <span>Costo unitario: {pesos(m.unitCost)}</span>}
                </div>
                <strong>{signed(m.quantity)}</strong>
              </li>
            ))}
          </ul>
        ) : <p>Todavía no hay movimientos. Registra una entrada cuando llegue mercancía.</p>}
        {read && read.movements.length > limit && <Button className="more" onClick={() => setLimit(limit + PAGE)}>Mostrar más</Button>}
      </section>
    </article>
  );
}
