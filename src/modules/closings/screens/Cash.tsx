/** The cash drawer: what there should be, the last count and the history; and the forms that add to it. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate } from "../../../common/dates";
import "../../../common/list-detail.css";
import { MoneyNav } from "../../../common/MoneyNav";
import type { Nav } from "../../../common/nav";
import { PAGE } from "../../../common/useListDetail";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { type CashCount, type CashMovement, differenceOf, isStartingPoint } from "../domain";
import { listCash } from "../use-cases";
import { CountForm, MovementForm } from "./CashForms";
import "./closings.css";
import { differenceWords } from "./words";
import { useRead } from "../../../common/useRead";
import { useToday } from "../../../common/useToday";

export function Cash({ database, version, page, nav, onDirty }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  page: string;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
}) {
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    main.current?.querySelector("h1")?.focus();
  }, [page]);
  const form = { database, onDirty, onDone: () => nav.saved("#dinero/caja"), onCancel: () => nav.guard(() => nav.leave("#dinero/caja")) };

  return (
    <main className="page closings" ref={main}>
      {page === "cash-movement" ? <MovementForm {...form} />
        : page === "cash-count" ? <CountForm {...form} />
        : <Drawer database={database} version={version} nav={nav} />}
    </main>
  );
}

function Drawer({ database, version, nav }: { database: Database; version: number; nav: Nav }) {
  const now = useToday();
  // `version` is not used inside: it makes a merge read again.
  const read = useCallback(() => listCash(database, now), [database, now, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, failed, retry } = useRead(read, database);
  const [shown, setShown] = useState(PAGE);
  const last = data?.counts[0];
  const starting = (count: CashCount) => isStartingPoint(count, data?.counts ?? []);
  const history: ({ count: CashCount } | { movement: CashMovement })[] = data
    ? [...data.counts.map((count) => ({ count })), ...data.movements.map((movement) => ({ movement }))]
      // Stable: within a day the counts stay first, each kind in its own order.
      .sort((a, b) => ("count" in b ? b.count : b.movement).date.localeCompare(("count" in a ? a.count : a.movement).date))
    : [];

  return (
    <>
      <MoneyNav current="#dinero/caja" onGo={(hash) => { if (hash !== "#dinero/caja") nav.go(hash); }} />
      <h1 tabIndex={-1}>Caja</h1>
      {failed ? (
        <>
          <p role="alert" className="mt-4">No se pudo leer la caja.</p>
          <Button className="mt-4" onClick={retry}>Reintentar</Button>
        </>
      ) : !data ? <p role="status" className="mt-4">Cargando…</p> : (
        <>
          {data.unreadable > 0 && (
            <p role="alert" className="ui-warning mt-4">
              {data.unreadable === 1 ? "Hay un registro que no se puede leer. No se borró, pero no entra en el cálculo:" : `Hay ${data.unreadable} registros que no se pueden leer. No se borraron, pero no entran en el cálculo:`}
              {" "}el efectivo que debería haber puede estar incompleto.
            </p>
          )}
          <section className="closings-figure" aria-label="Efectivo en la caja">
            {last?.date === now ? <Counted count={last} starting={starting(last)} after={data.after} /> : (
              <>
                <span>Debe haber en la caja</span>
                <b>{pesos(data.expected)}</b>
                {data.expected < 0 && <p>Sale menos de cero: falta registrar dinero que entró. Cuenta la caja para partir de lo que hay.</p>}
                {!last && <p>Todavía no has contado la caja. El cálculo suma todo lo registrado; cuéntala para partir de lo que de verdad hay.</p>}
                {last && data.after !== 0 && (
                  <p role="alert" className="ui-warning mt-3">
                    Después de contar se registraron {pesos(Math.abs(data.after))} {data.after > 0 ? "más" : "menos"} en efectivo con fecha del {longDate(last.date)} o anterior. No están incluidos en lo que debe haber: vuelve a contar la caja.
                  </p>
                )}
              </>
            )}
          </section>
          <div className="closings-actions">
            <Button variant="solid" onClick={() => nav.go("#dinero/caja/conteo")}>Contar la caja</Button>
            <Button onClick={() => nav.go("#dinero/caja/movimiento")}>Meter o sacar dinero</Button>
          </div>
          {last && (
            <section aria-labelledby="last-count">
              <h2 id="last-count">Último conteo</h2>
              <dl className="closings-lines">
                <div><dt>Fecha</dt><dd>{longDate(last.date)}</dd></div>
                <div><dt>Contado</dt><dd>{pesos(last.counted)}</dd></div>
                {!starting(last) && <div><dt>Debía haber</dt><dd>{pesos(last.expected)}</dd></div>}
                <div className="closings-total">
                  <dt>Diferencia</dt>
                  <dd className={!starting(last) && differenceOf(last) ? "alert" : undefined}>{differenceWords(last, starting(last))}</dd>
                </div>
              </dl>
            </section>
          )}
          <section aria-labelledby="cash-history">
            <h2 id="cash-history">Historial</h2>
            {!history.length ? <p className="mt-3">Todavía no hay movimientos ni conteos.</p> : (
              <ul className="closings-history">
                {history.slice(0, shown).map((row) => ("count" in row ? (
                  <li key={row.count.id}>
                    <span><b>Conteo: {differenceWords(row.count, starting(row.count))}</b><span className="meta">{longDate(row.count.date)}</span>
                      {!starting(row.count) && <span className="meta">Debía haber {pesos(row.count.expected)}</span>}
                      {row.count.note && <span className="meta">{row.count.note}</span>}</span>
                    <b>{pesos(row.count.counted)}</b>
                  </li>
                ) : (
                  <li key={row.movement.id}>
                    <span><b>{row.movement.cents > 0 ? "Entró" : "Salió"}: {row.movement.reason}</b><span className="meta">{longDate(row.movement.date)}</span></span>
                    <b>{row.movement.cents > 0 && "+"}{pesos(row.movement.cents)}</b>
                  </li>
                )))}
              </ul>
            )}
            {history.length > shown && <Button className="more" onClick={() => setShown(shown + PAGE)}>Mostrar más</Button>}
            <p className="ui-hint mt-4">Lo guardado aquí no se edita ni se borra. Si te equivocaste en un movimiento, registra otro al revés; si fue en un conteo, vuelve a contar.</p>
          </section>
        </>
      )}
    </>
  );
}

/** The headline on a day already counted: what was counted stands, and what was recorded afterwards is only warned of. */
function Counted({ count, starting, after }: { count: CashCount; starting: boolean; after: number }) {
  return (
    <>
      <span>Contaste hoy</span>
      <b>{pesos(count.counted)}</b>
      <p>{differenceWords(count, starting)}</p>
      {after !== 0 && (
        <p role="alert" className="ui-warning mt-3">
          Después de contar se registraron {pesos(Math.abs(after))} {after > 0 ? "más" : "menos"} en efectivo. Si ese dinero {after > 0 ? "entró" : "salió"} después, vuelve a contar: mañana se parte de {pesos(count.counted)}.
        </p>
      )}
    </>
  );
}
