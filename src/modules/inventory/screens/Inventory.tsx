/** The products: the list beside the product, its form or the form of a movement. */
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "../../../common/Button";
import "../../../common/list-detail.css";
import type { Nav } from "../../../common/nav";
import { useListDetail } from "../../../common/useListDetail";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { type MovementDraft, PRODUCT_LISTS, type ProductFilter, repeatedSkus, searchProducts } from "../domain";
import { listProducts } from "../use-cases";
import { ImportScreen } from "./ImportScreen";
import { MovementForm } from "./MovementForm";
import { ProductForm } from "./ProductForm";
import { ProductRecord, StockNote } from "./ProductRecord";
import "./inventory.css";

export function Inventory({ database, version, page, id, filter: asked, nav, onDirty }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  page: "inventory" | "import" | "product-new" | "product" | "product-edit" | "movement";
  id?: string;
  /** The filter the address of the list says. */
  filter?: ProductFilter;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof listProducts>>>();
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(asked);
  // On the list the address says the filter; on a product it stays as it was.
  if (page === "inventory" && filter !== asked) setFilter(asked);
  /** What the movement form starts with: the button that was pressed. */
  const [kind, setKind] = useState<MovementDraft["kind"]>("Entrada");

  /** Never rejects: it also follows a save, which must not be reported as failed if only this is. */
  const load = useCallback(() => listProducts(database).then((read) => { setData(read); setFailed(false); }, () => setFailed(true)), [database]);
  useEffect(() => { void load(); }, [load, version]);

  const all = useMemo(() => data?.products ?? [], [data]);
  const groups = useMemo(() => repeatedSkus(all), [all]);
  const counts = { low: all.filter((p) => p.low).length, off: all.filter((p) => !p.active).length };
  const found = useMemo(
    () => searchProducts(q, all.filter((p) => (filter === "off" ? !p.active : p.active && (filter !== "low" || p.low)))),
    [q, all, filter],
  );

  const form = page === "product-new" || page === "product-edit" || page === "movement" ? `${page}-${id}` : "";
  const { wide, panel, detail, search, shown, more, restart } = useListDetail({
    ready: !!data, page, id, form, base: "#producto/", index: found.findIndex((p) => p.id === id),
    atList: page === "inventory", keepsList: page === "inventory" || page === "product",
  });
  const type = (text: string) => { setQ(text); restart(); };
  const show = (next?: ProductFilter) => {
    restart();
    if (page === "inventory") nav.replace(next ? PRODUCT_LISTS[next] : "#inventario");
    else setFilter(next);
  };
  const toggle = (next: ProductFilter) => show(filter === next ? undefined : next);

  const rows = useMemo(() => (
    <ul className="rows products">
      {found.slice(0, shown).map((p) => (
        <li key={p.id}>
          <a href={`#producto/${p.id}`} aria-current={p.id === id ? "true" : undefined}>
            <span className="product-text">
              <b>{p.description}</b>
              <span className="meta">
                {p.sku && <span>SKU {p.sku}</span>}
                {p.category && <span>{p.category}</span>}
                {p.model && <span>{p.model}</span>}
              </span>
              <StockNote product={p} />
            </span>
            <span className="product-figures">
              <b>{p.price === null ? "Sin precio" : <><span className="sr-only">Precio </span>{pesos(p.price)}</>}</b>
              <span>Existencia: {p.stock}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  ), [found, id, shown]);

  const create = () => nav.guard(() => { if (page !== "product-new") nav.go("#producto-nuevo"); });
  const toImport = () => nav.guard(() => { if (page !== "import") nav.go("#inventario/importar"); });
  const openFirst = (e: FormEvent) => {
    e.preventDefault();
    if (found[0] && found[0].id !== id) nav.go(`#producto/${found[0].id}`);
  };
  /** After a save: the list first, so that the page it goes to already has it. */
  const saved = async (productId: string, stillOpen: () => boolean) => {
    await load();
    // If the form is already gone, the unsaved flag belongs to whatever is open now.
    if (!stillOpen()) return;
    onDirty(false);
    if (page === "product-new") nav.replace(`#producto/${productId}`);
    else nav.saved(`#producto/${productId}`);
  };
  const cancel = () => nav.guard(() => nav.leave(id ? `#producto/${id}` : "#inventario"));

  const product = id ? all.find((p) => p.id === id) : undefined;
  const Heading = wide ? "h2" : "h1";

  const content = () => {
    if (!data) return null;
    if (page === "inventory") return (
      <div className="invite">
        <h1 tabIndex={-1}>{all.length ? "Elige un producto" : "Registra tu primer producto"}</h1>
        <p>{all.length ? "Búscalo o tócalo en la lista." : "Usa «Nuevo producto» o «Importar Excel»."}</p>
      </div>
    );
    if (page === "import") return <ImportScreen database={database} version={version} wide={wide} onDirty={onDirty} onImported={load} onClose={cancel} />;
    if (page !== "product-new" && !product) return (
      <div>
        <h1 tabIndex={-1}>No encontramos ese producto</h1>
        <Button className="mt-4" onClick={nav.home}>Ver productos</Button>
      </div>
    );
    if (page === "product") return (
      <ProductRecord database={database} version={version} product={product!} wide={wide} onBack={nav.home}
        onEdit={() => nav.go(`#producto/${id}/editar`)} onMove={(k) => { setKind(k); nav.go(`#producto/${id}/movimiento`); }} />
    );
    if (page === "movement") return <MovementForm database={database} product={product!} initialKind={kind} onDirty={onDirty} onSaved={saved} onCancel={cancel} />;
    return (
      <ProductForm database={database} product={page === "product-edit" ? product : undefined} list={all} onDirty={onDirty} onSaved={saved} onRead={load} onCancel={cancel} />
    );
  };

  const nothing = () => {
    if (!all.length) return (
      <div className="empty">
        <p>Todavía no hay productos. Registra el primero con «Nuevo producto» o tráelos de tu Excel.</p>
        <Button className="mt-4" onClick={toImport}>Importar Excel</Button>
      </div>
    );
    const [what, hint] = q.trim() ? [`Ningún producto coincide con “${q.trim()}”.`, "Revisa cómo lo escribiste."]
      : filter === "low" ? ["No hay productos con existencia baja.", ""]
      : filter === "off" ? ["No hay productos desactivados.", ""]
      : ["No hay productos activos.", "Están en «Desactivados»."];
    return (
      <div className="empty">
        <p role="status"><b>{what}</b></p>
        {hint && <p>{hint}</p>}
      </div>
    );
  };

  return (
    <main className="split inventory">
      <section className="panel" ref={panel} hidden={!wide && page !== "inventory"} aria-label="Lista de productos">
        <div className="panel-top">
          <form role="search" onSubmit={openFirst}>
            <input ref={search} type="search" spellCheck={false} autoComplete="off" enterKeyHint="go" aria-label="Buscar productos" placeholder="Producto o SKU…" value={q} onChange={(e) => type(e.target.value)} />
          </form>
          <div className="panel-actions">
            <Button onClick={create}>Nuevo producto</Button>
            {all.length > 0 && <Button variant="text" onClick={toImport}>Importar Excel</Button>}
          </div>
          <div className="filters" role="group" aria-label="Mostrar">
            <button type="button" aria-pressed={filter === "low"} onClick={() => toggle("low")}>Existencia baja <b>{counts.low}</b></button>
            <button type="button" aria-pressed={filter === "off"} onClick={() => toggle("off")}>Desactivados <b>{counts.off}</b></button>
          </div>
        </div>
        <div className="count">
          <Heading tabIndex={-1}>Productos {data && <span>{found.length}</span>}</Heading>
          {(q || filter) && <button type="button" onClick={() => { type(""); show(); search.current?.focus(); }}>Ver todos</button>}
        </div>
        <div className="results">
          {failed ? (
            <div className="empty">
              <p role="alert">No se pudieron leer los productos.</p>
              <Button className="mt-4" onClick={() => { setFailed(false); void load(); }}>Reintentar</Button>
            </div>
          ) : !data ? <p role="status" className="empty">Cargando…</p> : (
            <>
              {data.unreadable > 0 && (
                <p role="alert" className="ui-warning list-notice">
                  {data.unreadable === 1 ? "No se pudo leer un producto. No se borró: sigue guardado."
                    : `No se pudieron leer ${data.unreadable} productos. No se borraron: siguen guardados.`}
                </p>
              )}
              {data.unreadableSales > 0 && (
                <p role="alert" className="ui-warning list-notice">
                  No se pudo leer por completo alguna venta: revisa las existencias. Las ventas siguen guardadas.
                </p>
              )}
              {groups.length > 0 && (
                <div role="status" className="ui-warning list-notice">
                  <p>Hay productos con el mismo SKU. Corrígelo en «Editar».</p>
                  <ul>
                    {groups.map((group) => (
                      <li key={group[0]!.id}>
                        SKU {group[0]!.sku}:{" "}
                        {group.map((p, i) => <span key={p.id}>{i > 0 && ", "}<a href={`#producto/${p.id}`}>{p.description}</a></span>)}
                      </li>
                    ))}
                  </ul>
                </div>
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
      {(wide || page !== "inventory") && <div className="detail" key={`${page}-${id}`} ref={detail}>{content()}</div>}
    </main>
  );
}
