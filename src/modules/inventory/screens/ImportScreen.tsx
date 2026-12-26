/** Importing the store's Excel: choose the file, read the report, confirm. The file stays in memory only. */
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { Checkbox } from "../../../common/Checkbox";
import { today } from "../../../common/dates";
import { PAGE } from "../../../common/useListDetail";
import type { Database } from "../../../core/database/connection";
import { pesos } from "../../../shared/money";
import { XlsxError } from "../../../shared/xlsx";
import { groupRows, type ImportEntry, type ImportRow, reasonText } from "../import";
import { importProducts, readImport } from "../use-cases";

const UNREADABLE = "No se pudo leer el archivo. Vuelve a elegirlo.";

export function ImportScreen({ database, version, wide, onDirty, onImported, onClose }: {
  database: Database;
  /** Grows when data came from a backup: the report is made again. */
  version: number;
  wide: boolean;
  onDirty: (dirty: boolean) => void;
  onImported: () => Promise<void>;
  onClose: () => void;
}) {
  const [file, setFile] = useState<Uint8Array>();
  const [entries, setEntries] = useState<ImportEntry[]>();
  /** Row numbers; kept when the same file is classified again. */
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState<{ added: number; skipped: number }>();
  const busy = useRef(false);
  const alive = useRef(true);
  const title = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLParagraphElement>(null);

  const groups = useMemo(() => entries && groupRows(entries), [entries]);
  const picked = groups ? [...groups.ready, ...groups.review].filter((r) => chosen.has(r.row)) : [];
  const dirty = !done && !!groups && groups.ready.length + groups.review.length > 0;

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const fail = useCallback((e: unknown) => {
    setReading(false);
    setFile(undefined);
    setError(e instanceof XlsxError ? e.message : UNREADABLE);
  }, []);

  const fresh = useRef(false);
  useEffect(() => {
    if (!file) return;
    let current = true;
    readImport(database, file).then((read) => {
      if (!current) return;
      if (fresh.current) setChosen(new Set(groupRows(read).ready.map((r) => r.row)));
      fresh.current = false;
      setEntries(read);
      setReading(false);
    }, (e) => { if (current) fail(e); });
    return () => { current = false; };
  }, [database, file, version, fail]);

  // Each step starts at its top; the result is what there is to read at the end.
  const step = done ? "done" : entries ? "report" : "choose";
  useEffect(() => { (step === "done" ? result : title).current?.focus(); }, [step]);

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = ""; // picking the same file again must count
    if (!picked) return;
    setEntries(undefined);
    setFile(undefined);
    setError("");
    setFailed(false);
    setReading(true);
    fresh.current = true;
    picked.arrayBuffer().then((bytes) => setFile(new Uint8Array(bytes)), fail);
  }

  async function confirm() {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailed(false);
    try {
      const saved = await importProducts(database, picked, today());
      await onImported();
      if (alive.current) setDone(saved);
    } catch {
      setFailed(true);
    }
    busy.current = false;
    setSaving(false);
  }

  const choose = (rows: ImportRow[], on: boolean) => {
    setFailed(false);
    setChosen((before) => {
      const next = new Set(before);
      for (const { row } of rows) {
        if (on) next.add(row);
        else next.delete(row);
      }
      return next;
    });
  };

  const fileButton = (label: string, variant: "solid" | "outline") => (
    <label className="ui-button file" data-variant={variant} aria-disabled={reading || saving}>
      {label}
      <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={pick} disabled={reading || saving} />
    </label>
  );

  const content = () => {
    if (done) {
      const skipped = done.skipped + (groups?.existing.length ?? 0);
      return (
        <>
          <p ref={result} tabIndex={-1} role="status" className="outcome">
            {done.added === 0 ? "No se agregó ningún producto." : done.added === 1 ? "Se agregó 1 producto." : `Se agregaron ${done.added} productos.`}
            {skipped > 0 && (skipped === 1 ? " 1 ya estaba y no se cambió." : ` ${skipped} ya estaban y no se cambiaron.`)}
          </p>
          <div className="import-buttons"><Button variant="solid" onClick={onClose}>Ver el inventario</Button></div>
        </>
      );
    }
    if (!groups) return (
      <>
        <p>Solo se lee la hoja «Inventario». Tu archivo de Excel no se modifica y nada se guarda hasta que confirmes.</p>
        <p>Importa en un solo dispositivo y después pasa los datos al otro con Respaldo.</p>
        {error && <p role="alert" className="ui-error">{error}</p>}
        <div className="import-buttons">
          {fileButton("Elegir archivo", "solid")}
          <Button onClick={onClose}>Cancelar</Button>
        </div>
        <p role="status">{reading && "Leyendo…"}</p>
      </>
    );
    const importable = groups.ready.length + groups.review.length;
    const unpriced = groups.ready.filter((r) => r.draft.price === null).length;
    const counts = [
      ["Listos", groups.ready.length], ["Por revisar", groups.review.length], ["No se pueden importar", groups.blocked.length],
      ["Ya están en tu inventario", groups.existing.length], ["Ignoradas (notas)", groups.ignored.length],
    ] as const;
    return (
      <fieldset disabled={saving}>
        <p><b>Todavía no se ha guardado nada.</b></p>
        <dl className="import-counts">
          {counts.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}
        </dl>
        <div className="import-buttons">
          {fileButton("Elegir otro archivo", "outline")}
          <Button onClick={onClose}>Cancelar</Button>
        </div>
        {groups.ready.length > 0 && (
          <Group title="Listos" rows={groups.ready} chosen={chosen} onChoose={choose}>
            {unpriced > 0 && <p>{unpriced === 1 ? "1 entra sin precio" : `${unpriced} entran sin precio`}; puedes ponerlo después en «Editar».</p>}
          </Group>
        )}
        {groups.review.length > 0 && (
          <Group title="Revisa antes de importar" rows={groups.review} chosen={chosen} onChoose={choose} reasons>
            <p>No vienen marcados. Marca los que estén bien.</p>
          </Group>
        )}
        {groups.blocked.length > 0 && (
          <Group title="No se pueden importar" rows={groups.blocked} reasons>
            <p>Corrígelos en Excel, guarda el archivo y elígelo otra vez.</p>
          </Group>
        )}
        {groups.existing.length > 0 && (
          <Group title="Ya están en tu inventario" rows={groups.existing}>
            <p>No se cambian.</p>
          </Group>
        )}
        {groups.ignored.length > 0 && <Ignored rows={groups.ignored} />}
        {entries!.length === 0 && <p role="status" className="mt-4">La hoja «Inventario» no tiene productos.</p>}
        <div className="import-confirm">
          {failed && <p role="alert" className="ui-error">No se pudo importar y no se guardó nada. Vuelve a intentar.</p>}
          {!picked.length && <p id="import-why">{importable ? "Marca al menos un producto para importar." : "Este archivo no tiene productos nuevos que importar."}</p>}
          <Button variant="solid" onClick={() => void confirm()} disabled={!picked.length || saving} aria-describedby={picked.length ? undefined : "import-why"}>
            {saving ? "Importando…" : picked.length === 1 ? "Importar 1 producto" : `Importar ${picked.length} productos`}
          </Button>
        </div>
      </fieldset>
    );
  };

  return (
    <div className="import">
      {!wide && <Button variant="text" className="back" onClick={onClose}>‹ Volver</Button>}
      <h1 ref={title} tabIndex={-1}>Importar Excel</h1>
      {content()}
    </div>
  );
}

/** A hundred rows at a time; choosing all counts the ones not drawn too. Without `chosen`, only to read. */
function Group({ title, rows, chosen, onChoose, reasons, children }: {
  title: string;
  rows: ImportRow[];
  chosen?: ReadonlySet<number>;
  onChoose?: (rows: ImportRow[], on: boolean) => void;
  reasons?: boolean;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  const marked = chosen ? rows.filter((r) => chosen.has(r.row)).length : 0;
  return (
    <section aria-label={title}>
      <h2>{title} ({rows.length})</h2>
      {children}
      {chosen && (
        <div className="import-all">
          <Checkbox label={`Seleccionar todos (${marked} de ${rows.length})`} checked={marked === rows.length}
            ref={(box) => { if (box) box.indeterminate = marked > 0 && marked < rows.length; }} onChange={(e) => onChoose!(rows, e.target.checked)} />
        </div>
      )}
      <ul className="import-rows">
        {rows.slice(0, shown).map((r) => (
          <li key={r.row}>
            {chosen ? <Checkbox label={<Row entry={r} reasons={reasons} />} checked={chosen.has(r.row)} onChange={(e) => onChoose!([r], e.target.checked)} />
              : <Row entry={r} reasons={reasons} />}
          </li>
        ))}
      </ul>
      {rows.length > shown && <Button className="more" onClick={() => setShown(shown + PAGE)}>Mostrar más</Button>}
    </section>
  );
}

/** Spans only: it also goes inside the label of its checkbox. */
function Row({ entry: { row, draft, stock, reasons: why }, reasons }: { entry: ImportRow; reasons?: boolean }) {
  return (
    <span className="import-row">
      <span className="import-number">Fila {row}</span>
      <b>{draft.description || draft.sku || "Sin descripción"}</b>
      <span className="meta">
        {draft.sku && <span>SKU {draft.sku}</span>}
        {draft.model && <span>{draft.model}</span>}
        <span>Existencia: {stock ?? "sin dato"}</span>
        <span>{draft.cost === null ? "Sin costo" : `Costo ${pesos(draft.cost)}`}</span>
        <span>{draft.price === null ? "Sin precio" : `Precio ${pesos(draft.price)}`}</span>
      </span>
      {reasons && <span className="import-reasons">{why.map((reason, i) => <span key={i}>{reasonText(reason)}</span>)}</span>}
    </span>
  );
}

function Ignored({ rows }: { rows: ReturnType<typeof groupRows>["ignored"] }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <details>
      <summary>Ignoradas ({rows.length})</summary>
      <ul className="import-rows">
        {rows.slice(0, shown).map((r) => <li key={r.row}><span className="import-number">Fila {r.row}</span><br />{reasonText(r)}</li>)}
      </ul>
      {rows.length > shown && <Button className="more" onClick={() => setShown(shown + PAGE)}>Mostrar más</Button>}
    </details>
  );
}
