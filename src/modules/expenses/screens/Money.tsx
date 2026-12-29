/** Expenses and fixed expenses: each list beside the one that is open or its form. */
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "../../../common/Button";
import { longDate, today } from "../../../common/dates";
import "../../../common/list-detail.css";
import { MoneyNav } from "../../../common/MoneyNav";
import type { Nav } from "../../../common/nav";
import { useListDetail } from "../../../common/useListDetail";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { plain } from "../../../shared/validation";
import { expenseState, fixedData, type FixedExpense, hasEnded, inForce, paidTwice } from "../domain";
import { listExpenses, listFixedExpenses } from "../use-cases";
import { ExpenseForm } from "./ExpenseForm";
import { ExpenseRecord } from "./ExpenseRecord";
import { FixedExpenseValue } from "./ExpenseValue";
import { AmountForm, FixedForm } from "./FixedForms";
import "./money.css";

type Page = "expenses" | "expense-new" | "expense" | "expense-edit" | "fixed-list" | "fixed-new" | "fixed" | "fixed-edit" | "fixed-amount" | "fixed-pay";
type Filter = "owed" | "voided";

const sum = (values: { amount: number }[]) => values.reduce((total, v) => total + v.amount, 0);
const read = (database: Database) => Promise.all([listExpenses(database), listFixedExpenses(database)]).then(([expenses, fixed]) => ({ expenses, fixed }));

export function Money({ database, version, page, id, nav, onDirty }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  page: Page;
  /** The expense's, or the fixed expense's on "fixed" pages. */
  id?: string;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof read>>>();
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>();
  const now = today();
  const fixedView = page.startsWith("fixed");

  /** Never rejects: it also follows a save, which must not be reported as failed if only this is. */
  const load = useCallback(() => read(database).then((r) => { setData(r); setFailed(false); }, () => setFailed(true)), [database]);
  useEffect(() => { void load(); }, [load, version]);

  const all = useMemo(() => [...(data?.expenses.values ?? [])].sort((a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description, "es")), [data]);
  const fixed = useMemo(() => [...(data?.fixed.values ?? [])].sort((a, b) => a.description.localeCompare(b.description, "es") || a.firstDay.localeCompare(b.firstDay)), [data]);
  const found = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    return all.filter((e) => (filter === "voided" ? e.voided : !e.voided && (filter !== "owed" || !e.paidDate))
      && words.every((w) => plain(`${e.description} ${e.category} ${e.supplier}`).includes(w)));
  }, [all, q, filter]);
  const categories = useMemo(() => [...new Set([...all, ...fixed].map((e) => e.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [all, fixed]);
  const counts = { owed: all.filter((e) => expenseState(e) === "Por pagar").length, voided: all.filter((e) => e.voided).length };

  const isList = page === "expenses" || page === "fixed-list";
  const form = isList || page === "expense" || page === "fixed" ? "" : `${page}-${id}`;
  const { wide, panel, detail, search, shown, more, restart } = useListDetail({
    ready: !!data, page, id, form, base: fixedView ? "#dinero/fijo/" : "#dinero/gasto/", index: fixedView ? -1 : found.findIndex((e) => e.id === id),
    atList: isList, keepsList: !form,
  });
  const type = (text: string) => { setQ(text); restart(); };
  const toggle = (next?: Filter) => { setFilter((f) => (f === next ? undefined : next)); restart(); };

  const list = fixedView ? "#dinero/fijos" : "#dinero";
  const open = (hash: string) => nav.guard(() => { if (location.hash !== hash) nav.go(hash); });
  const openFirst = (e: FormEvent) => {
    e.preventDefault();
    if (found[0] && found[0].id !== id) nav.go(`#dinero/gasto/${found[0].id}`);
  };
  /** After a save: the lists first, so that the page it goes to already has it. */
  const saved = (base: string) => async (savedId: string, stillOpen: () => boolean) => {
    await load();
    // If the form is already gone, the unsaved flag belongs to whatever is open now.
    if (!stillOpen()) return;
    onDirty(false);
    nav.saved(base + savedId);
  };
  const cancel = (fallback: string) => () => nav.guard(() => nav.leave(fallback));
  const Heading = wide ? "h2" : "h1";

  const missing = (title: string) => (
    <div>
      <h1 tabIndex={-1}>{title}</h1>
      <Button className="mt-4" onClick={nav.home}>Ver la lista</Button>
    </div>
  );

  const fixedContent = () => {
    const props = { database, onDirty, onRead: load, onSaved: saved("#dinero/fijo/") };
    if (page === "fixed-new") return <FixedForm {...props} categories={categories} onCancel={cancel(list)} />;
    const item = fixed.find((f) => f.id === id);
    if (!item) return missing("No podemos mostrar ese gasto fijo");
    const record = `#dinero/fijo/${item.id}`;
    if (page === "fixed-edit") return <FixedForm {...props} fixed={item} categories={categories} onCancel={cancel(record)} />;
    if (page === "fixed-amount") return <AmountForm {...props} fixed={item} onCancel={cancel(record)} />;
    if (page === "fixed-pay") {
      return <ExpenseForm database={database} fixed={item} categories={categories} onDirty={onDirty} onRead={load} onSaved={saved("#dinero/gasto/")} onCancel={cancel(record)} />;
    }
    return (
      <div className="record money-record">
        {!wide && <Button variant="text" className="back" onClick={nav.home}>‹ Volver</Button>}
        <h1 tabIndex={-1}>{item.description}</h1>
        <b className="money-amount">{pesos(item.amount)} al mes</b>
        <FixedExpenseValue value={fixedData(item)} brief />
        <p>Ya cuenta día por día en el resultado del mes; al registrar su pago, ese pago solo cuenta en la caja.</p>
        <div className="money-actions">
          <Button variant="solid" onClick={() => nav.go(`${record}/pago`)}>Registrar pago</Button>
          {!hasEnded(item, now) && <Button onClick={() => nav.go(`${record}/monto`)}>Cambiar monto</Button>}
          <Button onClick={() => nav.go(`${record}/editar`)}>Editar o terminar</Button>
        </div>
      </div>
    );
  };

  const content = () => {
    if (!data) return null;
    if (isList) {
      const [some, one, none] = fixedView ? [fixed.length, "Elige un gasto fijo", "Registra tu primer gasto fijo"] : [all.length, "Elige un gasto", "Registra tu primer gasto"];
      return (
        <div className="invite">
          <h1 tabIndex={-1}>{some ? one : none}</h1>
          <p>{some ? "Tócalo en la lista." : `Usa el botón «${fixedView ? "Nuevo gasto fijo" : "Nuevo gasto"}».`}</p>
        </div>
      );
    }
    if (fixedView) return fixedContent();
    const props = { database, onDirty, onRead: load };
    if (page === "expense-new") return <ExpenseForm {...props} categories={categories} onSaved={saved("#dinero/gasto/")} onCancel={cancel(list)} />;
    const item = all.find((e) => e.id === id);
    if (!item) return missing("No podemos mostrar ese gasto");
    const record = `#dinero/gasto/${item.id}`;
    if (page === "expense-edit") return <ExpenseForm {...props} expense={item} categories={categories} onSaved={saved("#dinero/gasto/")} onCancel={cancel(record)} />;
    return <ExpenseRecord key={item.id} {...props} expense={item} wide={wide} onBack={nav.home} onEdit={() => nav.go(`${record}/editar`)} />;
  };

  const expenseRows = () => {
    if (!all.length) return (
      <div className="empty">
        <p>Todavía no hay gastos.</p>
        <Button className="mt-4" onClick={() => open("#dinero/gasto-nuevo")}>Registrar el primero</Button>
      </div>
    );
    if (!found.length) return (
      <p role="status" className="empty">
        <b>{q.trim() ? `Ningún gasto coincide con “${q.trim()}”.` : filter === "owed" ? "No hay gastos por pagar." : filter === "voided" ? "No hay gastos anulados." : "Todos los gastos están anulados."}</b>
      </p>
    );
    return (
      <>
        <ul className="rows money-rows">
          {found.slice(0, shown).map((e) => (
            <li key={e.id}>
              <a href={`#dinero/gasto/${e.id}`} aria-current={e.id === id ? "true" : undefined}>
                <span className="money-text">
                  <b>{e.description}</b>
                  <span className="meta">
                    <span>{longDate(e.date)}</span>
                    {e.category && <span>{e.category}</span>}
                    {e.supplier && <span>{e.supplier}</span>}
                  </span>
                </span>
                <span className="money-figures">
                  <b>{pesos(e.amount)}</b>
                  <span className={`money-state ${expenseState(e) === "Por pagar" ? "alert" : ""}`}>{expenseState(e)}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
        {found.length > shown && <Button className="more" onClick={more}>Mostrar más</Button>}
      </>
    );
  };

  const fixedRows = (items: FixedExpense[]) => (
    <ul className="rows money-rows">
      {items.map((f) => (
        <li key={f.id}>
          <a href={`#dinero/fijo/${f.id}`} aria-current={f.id === id ? "true" : undefined}>
            <span className="money-text">
              <b>{f.description}</b>
              <span className="meta">
                {f.category && <span>{f.category}</span>}
                {f.firstDay > now && <span>Empieza el {longDate(f.firstDay)}</span>}
                {f.lastDay && <span>{hasEnded(f, now) ? "Terminó" : "Termina"} el {longDate(f.lastDay)}</span>}
              </span>
            </span>
            <span className="money-figures"><b>{pesos(f.amount)}</b><span className="meta">al mes</span></span>
          </a>
        </li>
      ))}
    </ul>
  );
  const currentFixed = fixed.filter((f) => !hasEnded(f, now));
  const ended = fixed.filter((f) => hasEnded(f, now));
  const owed = sum(found.filter((e) => expenseState(e) === "Por pagar"));
  const unreadable = fixedView ? data?.fixed.unreadable : data?.expenses.unreadable;

  return (
    <main className="split money">
      <section className="panel" ref={panel} hidden={!wide && !isList} aria-label={fixedView ? "Lista de gastos fijos" : "Lista de gastos"}>
        <div className="panel-top">
          <MoneyNav current={list} onGo={open} />
          {!fixedView && (
            <form role="search" onSubmit={openFirst}>
              <input ref={search} type="search" spellCheck={false} autoComplete="off" enterKeyHint="go" aria-label="Buscar gastos" placeholder="Buscar gasto…" value={q} onChange={(e) => type(e.target.value)} />
            </form>
          )}
          <Button onClick={() => open(fixedView ? "#dinero/fijo-nuevo" : "#dinero/gasto-nuevo")}>{fixedView ? "Nuevo gasto fijo" : "Nuevo gasto"}</Button>
          {!fixedView && (
            <div className="filters" role="group" aria-label="Mostrar">
              <button type="button" aria-pressed={!filter} onClick={() => toggle()}>Todos</button>
              <button type="button" aria-pressed={filter === "owed"} onClick={() => toggle("owed")}>Por pagar <b>{counts.owed}</b></button>
              <button type="button" aria-pressed={filter === "voided"} onClick={() => toggle("voided")}>Anulados <b>{counts.voided}</b></button>
            </div>
          )}
        </div>
        <div className="count">
          <Heading tabIndex={-1}>{fixedView ? "Gastos fijos" : "Gastos"} {data && <span>{fixedView ? currentFixed.length : found.length}</span>}</Heading>
        </div>
        <div className="results">
          {failed ? (
            <div className="empty">
              <p role="alert">No se pudieron leer los gastos.</p>
              <Button className="mt-4" onClick={() => { setFailed(false); void load(); }}>Reintentar</Button>
            </div>
          ) : !data ? <p role="status" className="empty">Cargando…</p> : (
            <>
              {!!unreadable && (
                <p role="alert" className="ui-warning list-notice">
                  {unreadable === 1 ? `No se pudo leer un gasto${fixedView ? " fijo" : ""}. No se borró: sigue guardado, pero no entra en las sumas.`
                    : `No se pudieron leer ${unreadable} gastos${fixedView ? " fijos" : ""}. No se borraron: siguen guardados, pero no entran en las sumas.`}
                </p>
              )}
              {!fixedView ? (
                <>
                  {paidTwice(all, fixed).length > 0 && (
                    <p role="alert" className="ui-warning list-notice">
                      Hay un gasto fijo registrado más de una vez en el mismo mes. Si está repetido, anula uno: {paidTwice(all, fixed).map((e) => <a key={e.id} className="patient-link" href={`#dinero/gasto/${e.id}`}>{e.description}, {longDate(e.date)} </a>)}
                    </p>
                  )}
                  {owed > 0 && <p className="money-total"><span>Por pagar</span><span>{pesos(owed)}</span></p>}
                  {expenseRows()}
                </>
              ) : !fixed.length ? (
                <div className="empty">
                  <p>Todavía no hay gastos fijos, como la renta o los sueldos.</p>
                  <Button className="mt-4" onClick={() => open("#dinero/fijo-nuevo")}>Registrar el primero</Button>
                </div>
              ) : (
                <>
                  <p className="money-total"><span>Al mes, vigentes hoy</span><span>{pesos(sum(currentFixed.filter((f) => inForce(f, now))))}</span></p>
                  {fixedRows(currentFixed)}
                  {ended.length > 0 && (
                    <>
                      <h2 className="money-ended">Terminados</h2>
                      {fixedRows(ended)}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </section>
      {(wide || !isList) && <div className="detail" key={`${page}-${id}`} ref={detail}>{content()}</div>}
    </main>
  );
}
