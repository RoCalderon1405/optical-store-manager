/** The weekly or monthly closing: cash and result, each apart. */
import { useCallback, useEffect, useRef } from "react";
import { Button } from "../../../common/Button";
import { longDate } from "../../../common/dates";
import "../../../common/list-detail.css";
import { MoneyNav } from "../../../common/MoneyNav";
import type { Nav } from "../../../common/nav";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { activeMethods, beside, monthOf, type Period, weekOf } from "../domain";
import { readClosing } from "../use-cases";
import "./closings.css";
import { useRead } from "../../../common/useRead";
import { useToday } from "../../../common/useToday";

type Closing = Awaited<ReturnType<typeof readClosing>>;

const monthName = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" });

/** "Diciembre de 2026" or "Del 21 al 27 de diciembre de 2026". */
function periodName({ from, to }: Period, month: boolean) {
  if (month) {
    const name = monthName.format(new Date(from));
    return name[0]!.toUpperCase() + name.slice(1);
  }
  const start = from.slice(0, 7) === to.slice(0, 7) ? String(Number(from.slice(8)))
    : from.slice(0, 4) === to.slice(0, 4) ? longDate(from).replace(/ de \d{4}$/, "") : longDate(from);
  return `Del ${start} al ${longDate(to)}`;
}

const address = ({ from }: Period, month: boolean) => `#dinero/cierres/${month ? `mes/${from.slice(0, 7)}` : `semana/${from}`}`;

export function Closings({ database, version, page, id, nav }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  page: string;
  /** A day of the week, or the month; without it, the current week. */
  id?: string;
  nav: Nav;
}) {
  const now = useToday();
  const month = page === "closing-month";
  const periodOf = month ? monthOf : weekOf;
  const asked = periodOf(id ? (month ? `${id}-01` : id) : now);
  const future = asked.from > now;
  const { from, to } = future ? periodOf(now) : asked;
  const { previous, next } = beside(periodOf, { from, to });

  // An address of a period that has not started shows the current one.
  const { replace } = nav;
  const current = address({ from, to }, month);
  useEffect(() => { if (future) replace(current); }, [future, current, replace]);

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { window.scrollTo(0, 0); heading.current?.focus(); }, []);

  // `version` is not used inside: it makes a merge read again.
  const read = useCallback(() => readClosing(database, { from, to }, now), [database, from, to, now, version]); // eslint-disable-line react-hooks/exhaustive-deps
  // By address: a new day, also of another week, does not empty the page while it is read.
  const { data, failed, retry } = useRead(read, `${page}/${id ?? ""}`);

  /** The other kind of period that has the last day seen of this one. */
  const change = (toMonth: boolean) => { if (toMonth !== month) nav.go(address((toMonth ? monthOf : weekOf)(to < now ? to : now), toMonth)); };
  const atLast = next.from > now;

  return (
    <main className="page closings">
      <MoneyNav current="#dinero/cierres" onGo={(hash) => { if (location.hash !== hash) nav.go(hash); }} />
      <h1 ref={heading} tabIndex={-1}>Cierres</h1>
      <div className="closings-kind" role="group" aria-label="Periodo">
        <button type="button" aria-pressed={!month} onClick={() => change(false)}>Semana</button>
        <button type="button" aria-pressed={month} onClick={() => change(true)}>Mes</button>
      </div>
      <h2 className="closings-period" aria-live="polite">{periodName({ from, to }, month)}</h2>
      {to >= now && <p>{month ? "Este mes" : "Esta semana"} aún no termina: las cifras son hasta hoy.</p>}
      <div className="closings-actions">
        <Button onClick={() => nav.go(address(previous, month))}>‹ Anterior</Button>
        {/* Not `disabled`: the focus stays on it. */}
        <Button aria-disabled={atLast} onClick={() => { if (!atLast) nav.go(address(next, month)); }}>Siguiente ›</Button>
      </div>
      {failed ? (
        <>
          <p role="alert" className="mt-4">No se pudo calcular el cierre.</p>
          <Button className="mt-4" onClick={retry}>Reintentar</Button>
        </>
      ) : !data ? <p role="status" className="mt-4">Cargando…</p> : <Figures closing={data} />}
    </main>
  );
}

const several = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

function Unreadable({ unreadable }: { unreadable: Closing["unreadable"] }) {
  const lost = ([
    [unreadable.sales, "venta", "ventas"], [unreadable.returns, "devolución", "devoluciones"], [unreadable.payments, "pago", "pagos"],
    [unreadable.expenses, "gasto", "gastos"], [unreadable.fixedExpenses, "gasto fijo", "gastos fijos"],
  ] as const).filter(([n]) => n).map(([n, one, many]) => several(n, one, many));
  return lost.length > 0 && (
    <p role="alert" className="ui-warning mt-4">
      No se pudo leer: {lost.join(", ")}. No se borró nada, pero eso no entra en estas cifras: la caja y el resultado pueden estar incompletos.
    </p>
  );
}

function CostWarnings({ result }: { result: Closing["result"] }) {
  return (
    <>
      {result.linesWithoutCost > 0 && (
        <p role="alert" className="ui-warning mt-3">
          {several(result.linesWithoutCost, "concepto vendido no tiene", "conceptos vendidos no tienen")} costo guardado y se contó sin costo. Si costó algo, la ganancia real es menor.
        </p>
      )}
      {result.salesWithoutLaboratoryCost > 0 && (
        <p role="alert" className="ui-warning mt-3">
          {several(result.salesWithoutLaboratoryCost, "venta con laboratorio no tiene", "ventas con laboratorio no tienen")} el costo del laboratorio. La ganancia real es menor.
        </p>
      )}
    </>
  );
}

/** A line that adds (`sign` 1) or takes away (-1), written with its sign. Zero has none. */
function Line({ label, cents, sign = 1 }: { label: string; cents: number; sign?: 1 | -1 }) {
  const value = cents && sign * cents;
  return <div><dt>{label}</dt><dd>{value > 0 && "+"}{pesos(value)}</dd></div>;
}

function CashLines({ title, cash }: { title: string; cash: Closing["cash"]["total"] }) {
  return (
    <>
      <h4>{title}</h4>
      <dl className="closings-lines">
        <Line label="Cobrado" cents={cash.received} />
        <Line label="Reembolsado" cents={cash.refunded} sign={-1} />
        <Line label="Comisiones" cents={cash.fees} sign={-1} />
        <Line label="Gastos pagados" cents={cash.expenses} sign={-1} />
        <div className="closings-total"><dt>Neto</dt><dd>{pesos(cash.net)}</dd></div>
      </dl>
    </>
  );
}

function Figures({ closing }: { closing: Closing }) {
  const { cash, result } = closing;
  const methods = activeMethods(cash);
  return (
    <>
      <Unreadable unreadable={closing.unreadable} />
      <section aria-label="Totales">
        <div className="closings-figure">
          <span>Neto de caja</span> <b>{pesos(cash.total.net)}</b>
          {cash.total.net < 0 && <span>Salió más dinero del que entró</span>}
          <p>El dinero que entró menos el que salió en estos días.</p>
        </div>
        <div className="closings-figure">
          <span>{result.total < 0 ? "Pérdida" : "Ganancia"}</span> <b>{pesos(result.total)}</b>
          <p>Lo que se ganó o se perdió: cada venta cuenta el día que se hizo, se haya cobrado o no.</p>
        </div>
        <CostWarnings result={result} />
      </section>
      <section aria-labelledby="closing-cash">
        <h3 id="closing-cash">Caja</h3>
        <p className="mt-3">No incluye lo que metes o sacas de la caja a mano.</p>
        {!methods.length && <p className="mt-3">No hubo cobros ni gastos pagados en este periodo.</p>}
        {/* With a single one, its lines would be those of the total. */}
        {methods.length === 1 && <p className="mt-3">Todo fue con una sola forma de pago: {methods[0]!.method || "sin forma de pago"}.</p>}
        {methods.length > 1 && methods.map(({ method, ...lines }) => <CashLines key={method} title={method || "Sin forma de pago"} cash={lines} />)}
        <CashLines title="Todas las formas de pago" cash={cash.total} />
      </section>
      <section aria-labelledby="closing-result">
        <h3 id="closing-result">Resultado</h3>
        <dl className="closings-lines mt-3">
          <Line label="Ventas" cents={result.sales} />
          <Line label="Devoluciones" cents={result.returns} sign={-1} />
          <Line label="Cancelaciones" cents={result.cancellations} sign={-1} />
          <Line label="Costo de productos vendidos" cents={result.productCost} sign={-1} />
          <Line label="Costo recuperado por productos devueltos" cents={result.costPutBack} />
          <Line label="Laboratorio" cents={result.laboratory} sign={-1} />
          <Line label="Comisiones" cents={result.fees} sign={-1} />
          <Line label="Gastos" cents={result.expenses} sign={-1} />
          <Line label="Gastos fijos, la parte de estos días" cents={result.fixed} sign={-1} />
        </dl>
      </section>
    </>
  );
}
