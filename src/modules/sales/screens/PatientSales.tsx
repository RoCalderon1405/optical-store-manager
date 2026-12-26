/** The sales inside the patient record. */
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../../common/Button";
import "../../../common/list-detail.css";
import { today } from "../../../common/dates";
import type { Database } from "../../../core/database/connection";
import { salesOfPatient, type SaleList } from "../use-cases";
import { SaleRows } from "./SaleRows";

export function PatientSales({ database, version, patientId, onNew }: { database: Database; version: number; patientId: string; onNew: () => void }) {
  const [list, setList] = useState<SaleList | "failed">();
  const load = useCallback(() => salesOfPatient(database, patientId, today()).then(setList, () => setList("failed")), [database, patientId]);
  useEffect(() => { void load(); }, [load, version]);

  return (
    <section className="patient-sales" aria-labelledby="patient-sales">
      <div className="patient-sales-head">
        <h2 id="patient-sales">Ventas</h2>
        <Button onClick={onNew}>Nueva venta</Button>
      </div>
      {list === "failed" ? (
        <>
          <p role="alert">No se pudieron leer las ventas.</p>
          <Button onClick={() => { setList(undefined); void load(); }}>Reintentar</Button>
        </>
      ) : !list ? <p role="status">Cargando…</p> : (
        <>
          {list.unreadable > 0 && <p role="alert" className="ui-warning">No se pudo leer alguna venta: puede faltar aquí. Sigue guardada.</p>}
          {list.sales.length ? <SaleRows sales={list.sales} /> : <p>Todavía no tiene ventas.</p>}
        </>
      )}
    </section>
  );
}
