/** The sales: the list beside the sale or one of its forms. */
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "../../../common/Button";
import { today } from "../../../common/dates";
import "../../../common/list-detail.css";
import type { Nav } from "../../../common/nav";
import { useListDetail } from "../../../common/useListDetail";
import { useToday } from "../../../common/useToday";
import type { Database } from "../../../core/database/connection";
import type { Patient } from "../../patients/domain";
import { listPatients } from "../../patients/use-cases";
import type { Store } from "../../store/domain";
import { inFilter, SALE_LISTS, type SaleFilter, SaleError, searchSales } from "../domain";
import { listSales, readSale, type SaleDetail, type SaleList, type SaleSummary } from "../use-cases";
import { CancelForm } from "./CancelForm";
import { PaymentForm } from "./PaymentForm";
import { ProgressForm } from "./ProgressForm";
import { ReturnForm } from "./ReturnForm";
import { SaleForm } from "./SaleForm";
import { SaleRecord } from "./SaleRecord";
import { SaleRows } from "./SaleRows";

const FILTERS = [["owed", "Con adeudo"], ["overdue", "Vencidas"], ["pending", "Por entregar"]] as const;
const NONE = { owed: "No hay ventas con adeudo.", overdue: "No hay ventas vencidas.", pending: "No hay ventas por entregar." };

type Page = "sales" | "sale-new" | "sale" | "sale-progress" | "sale-payment" | "sale-refund" | "sale-return" | "sale-cancel" | "warranty";

export function Sales({ database, store, version, page, id, filter: asked, nav, onDirty }: {
  database: Database;
  /** For the head of the documents. */
  store: Store;
  /** Grows when data came from a backup. */
  version: number;
  page: Page;
  /** The sale's, or on "sale-new" the patient the sale starts with. */
  id?: string;
  /** The filter the address of the list says. */
  filter?: SaleFilter;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
}) {
  const [data, setData] = useState<SaleList & { patients: Patient[] }>();
  const [failed, setFailed] = useState(false);
  /** The sale on screen, or why it cannot be shown. */
  const [read, setRead] = useState<{ id: string; detail?: SaleDetail; why?: string }>();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(asked);
  // On the list the address says the filter; on a sale it stays as it was.
  if (page === "sales" && filter !== asked) setFilter(asked);
  const saleId = page === "sale-new" ? undefined : id;

  // What is overdue changes with the day.
  const now = useToday();
  /** Neither rejects: they also follow a save, which must not be reported as failed if only this is. */
  const loadList = useCallback(
    () => Promise.all([listSales(database, now), listPatients(database)]).then(([list, patients]) => { setData({ ...list, patients }); setFailed(false); }, () => setFailed(true)),
    [database, now],
  );
  const loadSale = useCallback(async () => {
    if (!saleId) return;
    await readSale(database, saleId, today()).then(
      (detail) => setRead({ id: saleId, detail }),
      (e) => setRead({ id: saleId, why: e instanceof SaleError ? e.message : "No se pudo leer la venta." }),
    );
  }, [database, saleId]);
  useEffect(() => { void loadList(); }, [loadList, version]);
  useEffect(() => { void loadSale(); }, [loadSale, version]);
  const load = useCallback(async () => { await Promise.all([loadList(), loadSale()]); }, [loadList, loadSale]);

  const all = useMemo(() => data?.sales ?? [], [data]);
  const people = useMemo(() => new Map((data?.patients ?? []).map((p) => [p.id, p])), [data]);
  const found = useMemo(() => searchSales(q, filter ? all.filter((s) => inFilter(s, filter)) : all, people), [q, filter, all, people]);
  const nameOf = useCallback((s: SaleSummary) => (s.patientId === null ? "Sin paciente" : people.get(s.patientId)?.name ?? "Paciente"), [people]);

  const isForm = page !== "sales" && page !== "sale";
  const { wide, panel, detail, search, shown, more, restart } = useListDetail({
    // The sale is read apart: the focus waits for its heading.
    ready: !!data && (!saleId || read?.id === saleId), page, id, form: isForm ? `${page}-${id}` : "", base: "#venta/", index: found.findIndex((s) => s.id === saleId),
    atList: page === "sales", keepsList: page === "sales" || page === "sale",
  });
  const type = (text: string) => { setQ(text); restart(); };
  const show = (next?: SaleFilter) => {
    restart();
    if (page === "sales") nav.replace(next ? SALE_LISTS[next] : "#ventas");
    else setFilter(next);
  };
  const rows = useMemo(() => <SaleRows sales={found.slice(0, shown)} current={saleId} title={nameOf} />, [found, shown, saleId, nameOf]);

  const create = () => nav.guard(() => { if (page !== "sale-new") nav.go("#venta-nueva"); });
  const openFirst = (e: FormEvent) => {
    e.preventDefault();
    if (found[0] && found[0].id !== saleId) nav.go(`#venta/${found[0].id}`);
  };
  /** After a save: what is read first, so that the page it goes to already has it. */
  const saved = async (savedId: string, stillOpen: () => boolean) => {
    await load();
    // If the form is already gone, the unsaved flag belongs to whatever is open now.
    if (!stillOpen()) return;
    onDirty(false);
    if (page === "sale-new" || page === "warranty") nav.replace(`#venta/${savedId}`);
    else nav.saved(`#venta/${savedId}`);
  };
  const cancel = () => nav.guard(() => nav.leave(saleId ? `#venta/${saleId}` : "#ventas"));
  const Heading = wide ? "h2" : "h1";

  const content = () => {
    if (!data) return null;
    if (page === "sales") return (
      <div className="invite">
        <h1 tabIndex={-1}>{all.length ? "Elige una venta" : "Registra tu primera venta"}</h1>
        <p>{all.length ? "Búscala o tócala en la lista." : "Usa el botón «Nueva venta»."}</p>
      </div>
    );
    if (page === "sale-new") {
      return <SaleForm database={database} version={version} patients={data.patients} patientId={id && people.has(id) ? id : null} onDirty={onDirty} onSaved={saved} onCancel={cancel} />;
    }
    const current = read?.id === saleId ? read : undefined;
    if (!current) return <p role="status">Cargando…</p>;
    if (!current.detail) return (
      <div>
        <h1 tabIndex={-1}>No podemos mostrar esa venta</h1>
        <p>{current.why}</p>
        <Button className="mt-4" onClick={() => void loadSale()}>Reintentar</Button>
        <Button className="mt-4" onClick={nav.home}>Ver ventas</Button>
      </div>
    );
    const { sale } = current.detail;
    const form = { database, onDirty, onSaved: saved, onCancel: cancel };
    if (page === "sale-progress") return <ProgressForm {...form} sale={sale} voided={current.detail.voidedPayments.length > 0} onRead={load} />;
    if (page === "sale-payment" || page === "sale-refund") return <PaymentForm {...form} sale={sale} payments={current.detail.payments} refunding={page === "sale-refund"} />;
    if (page === "sale-return") return <ReturnForm {...form} detail={current.detail} />;
    if (page === "sale-cancel") return <CancelForm {...form} sale={sale} onRead={load} />;
    if (page === "warranty") return <SaleForm {...form} version={version} patients={data.patients} patientId={sale.patientId} original={sale} />;
    return (
      <SaleRecord key={sale.id} database={database} detail={current.detail} store={store} version={version} wide={wide} onBack={nav.home} onChanged={load}
        patientName={sale.patientId === null ? undefined : people.get(sale.patientId)?.name}
        originalFolio={all.find((s) => s.id === sale.warrantyOf)?.folio}
        onAction={(action) => nav.go(`#venta/${sale.id}/${action}`)} />
    );
  };

  const nothing = () => {
    if (!all.length) return <p className="empty">Todavía no hay ventas. Registra la primera con «Nueva venta».</p>;
    return (
      <div className="empty">
        <p role="status"><b>{q.trim() ? `Ninguna venta coincide con “${q.trim()}”.` : NONE[filter!]}</b></p>
        {q.trim() && <p>Busca por paciente, folio o teléfono.</p>}
      </div>
    );
  };

  return (
    <main className="split sales">
      <section className="panel" ref={panel} hidden={!wide && page !== "sales"} aria-label="Lista de ventas">
        <div className="panel-top">
          <form role="search" onSubmit={openFirst}>
            <input ref={search} type="search" spellCheck={false} autoComplete="off" enterKeyHint="go" aria-label="Buscar ventas" placeholder="Paciente, folio o teléfono…" value={q} onChange={(e) => type(e.target.value)} />
          </form>
          <Button onClick={create}>Nueva venta</Button>
          <div className="filters" role="group" aria-label="Mostrar">
            {FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => show(filter === key ? undefined : key)}>{label} <b>{all.filter((s) => inFilter(s, key)).length}</b></button>
            ))}
          </div>
        </div>
        <div className="count">
          <Heading tabIndex={-1}>Ventas {data && <span>{found.length}</span>}</Heading>
          {(q || filter) && <button type="button" onClick={() => { type(""); show(); search.current?.focus(); }}>Ver todas</button>}
        </div>
        <div className="results">
          {failed ? (
            <div className="empty">
              <p role="alert">No se pudieron leer las ventas.</p>
              <Button className="mt-4" onClick={() => { setFailed(false); void load(); }}>Reintentar</Button>
            </div>
          ) : !data ? <p role="status" className="empty">Cargando…</p> : (
            <>
              {data.unreadable > 0 && (
                <p role="alert" className="ui-warning list-notice">
                  {data.unreadable === 1 ? "No se pudo leer una venta. No se borró: sigue guardada."
                    : `No se pudieron leer ${data.unreadable} ventas. No se borraron: siguen guardadas.`}
                </p>
              )}
              {all.some((s) => s.toReview) && (
                <p role="alert" className="ui-warning list-notice">
                  Puede haber una devolución registrada dos veces. Revisa: {all.filter((s) => s.toReview).map((s) => <a key={s.id} className="patient-link" href={`#venta/${s.id}`}>venta {s.folio} </a>)}
                </p>
              )}
              {found.length ? (
                <>
                  {rows}
                  {found.length > shown && <Button className="more" onClick={more}>Mostrar más</Button>}
                </>
              ) : nothing()}
            </>
          )}
        </div>
      </section>
      {(wide || page !== "sales") && <div className="detail" key={`${page}-${id}`} ref={detail}>{content()}</div>}
    </main>
  );
}
