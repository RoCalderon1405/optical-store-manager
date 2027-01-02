/** Inicio: what the store needs to see on opening. */
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { dateTime, monthWord, shortDate } from "../../../common/dates";
import { useRead } from "../../../common/useRead";
import { useToday } from "../../../common/useToday";
import type { Database } from "../../../core/database/connection";
import { isConfigured } from "../../../core/google/auth";
import { pesos } from "../../../shared/money";
import { PRODUCT_LISTS } from "../../inventory/domain";
import { SALE_LISTS } from "../../sales/domain";
import { dueWhen } from "../domain";
import { readDashboard } from "../use-cases";
import "./home.css";

const Icon = ({ d }: { d: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

type Data = Awaited<ReturnType<typeof readDashboard>>;

export function Home({ database, version, lastBackup, notice, go, onSearch }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  /** The moment of the last backup of this device. */
  lastBackup?: string;
  notice: ReactNode;
  go: (hash: string) => void;
  /** To Pacientes with what was typed. */
  onSearch: (typed: string) => void;
}) {
  const now = useToday();
  // `version` is not used inside: it makes a merge read again.
  const read = useCallback(() => readDashboard(database, now), [database, now, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, failed, retry } = useRead(read, database);
  const [q, setQ] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { window.scrollTo(0, 0); heading.current?.focus(); }, []);

  const search = (e: FormEvent) => { e.preventDefault(); onSearch(q.trim()); };

  return (
    <main className="home">
      <h1 ref={heading} tabIndex={-1}>¿Quién está enfrente?</h1>
      {notice}
      <form role="search" onSubmit={search}>
        <input type="search" spellCheck={false} autoComplete="off" enterKeyHint="go" aria-label="Buscar por nombre o teléfono" placeholder="Nombre o teléfono…" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <div className="home-actions">
        <Button variant="solid" onClick={() => go("#venta-nueva")}>Nueva venta</Button>
        <Button onClick={() => go("#paciente-nuevo")}>Nuevo paciente</Button>
      </div>
      {failed ? (
        <div className="home-state">
          <p role="alert">No se pudo leer el resumen.</p>
          <Button className="mt-4" onClick={retry}>Reintentar</Button>
        </div>
      ) : !data ? <p role="status" className="home-state">Cargando…</p> : <Summary data={data} now={now} />}
      <p className="home-backup">
        <a href="#respaldo">{lastBackup ? `Último respaldo: ${dateTime(lastBackup)}` : "Todavía no hay un respaldo de este dispositivo."}</a>
      </p>
    </main>
  );
}

function Summary({ data, now }: { data: Data; now: string }) {
  return (
    <>
      {data.incomplete && (
        <p role="alert" className="ui-warning mt-4">Hay registros que no se pueden leer. No se borraron, pero las cifras de esta pantalla pueden estar incompletas.</p>
      )}
      <div className="home-columns">
        <div>
          <Appointments data={data} />
          <Jobs data={data} now={now} />
        </div>
        <div>
          <Money data={data} />
          <LowStock data={data} />
        </div>
      </div>
    </>
  );
}

function Appointments({ data }: { data: Data }) {
  return (
    <section aria-labelledby="home-appointments">
      <h2 id="home-appointments"><Icon d="M5 5h14v15H5zM5 10h14M9 3v4M15 3v4" />Citas de hoy</h2>
      {!data.appointments.length ? <p className="home-nothing">{data.noAppointments ? "No hay citas hoy" : "Ya no quedan citas por atender hoy"}</p> : (
        <ul className="home-rows home-jobs">
          {data.appointments.map((a) => (
            <li key={a.id}>
              <a href={`#cita/${a.id}`}>
                <b>{a.start}</b>
                <span>{a.name}{a.overlaps && <small className="alert">Se encima con otra cita</small>}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <a className="home-more" href="#agenda">Ver la agenda{data.appointmentCount > 0 && ` (${data.appointmentCount})`}</a>
      {isConfigured() && data.invitations > 0 && (
        <a className="home-more" href="#agenda">{data.invitations === 1 ? "1 invitación" : `${data.invitations} invitaciones`} por enviar o revisar</a>
      )}
    </section>
  );
}

function Jobs({ data, now }: { data: Data; now: string }) {
  return (
    <section aria-labelledby="home-jobs">
      <h2 id="home-jobs"><Icon d="M3 14a4 4 0 1 0 8 0 4 4 0 1 0-8 0M13 14a4 4 0 1 0 8 0 4 4 0 1 0-8 0M11 13q1-1 2 0M3 14l2-8M21 14l-2-8" />Por entregar</h2>
      {!data.jobs.length ? (
        <p className="home-nothing">{data.noSales ? "Aquí verás los lentes por entregar cuando registres una venta." : "No hay trabajos por entregar."}</p>
      ) : (
        <>
          <ul className="home-rows home-jobs">
            {data.jobs.map((job) => {
              const when = dueWhen(job.promisedDate, now);
              return (
                <li key={job.id}>
                  <a href={`#venta/${job.id}`}>
                    <b className={when === "late" ? "alert" : undefined}>
                      {when === "late" ? "Atrasado" : when === "today" ? "Hoy" : when === "none" ? "Sin fecha" : shortDate(job.promisedDate)}
                    </b>
                    <span>{job.name}<small><span className="ui-tag" data-tone={job.status === "Listo" ? "ok" : "info"}>{job.status}</span></small></span>
                  </a>
                </li>
              );
            })}
          </ul>
          <a className="home-more" href={SALE_LISTS.pending}>Ver todos ({data.pending})</a>
        </>
      )}
    </section>
  );
}

function Money({ data }: { data: Data }) {
  const month = monthWord(data.month.from);
  return (
    <section aria-labelledby="home-money">
      <h2 id="home-money"><Icon d="M3 7h18v11H3zM10 12.500a2 2 0 1 0 4 0 2 2 0 1 0-4 0" />Caja</h2>
      {data.noMoney ? <p className="home-nothing">Cuando vendas o anotes un gasto, aquí verás lo cobrado, lo que te deben y el resultado del mes.</p> : (
        <ul className="home-rows home-money">
          <li className="home-today"><a href="#dinero/cierres"><span>Cobrado hoy</span> <b>{pesos(data.today)}</b></a></li>
          <li><a href="#dinero/cierres"><span>En la semana</span> <b>{pesos(data.week)}</b></a></li>
          <li><a href={SALE_LISTS.owed}><span>Por cobrar</span> <b>{pesos(data.owed)}</b></a></li>
          <li><a href={SALE_LISTS.overdue} className={data.overdue ? "alert" : undefined}><span>Vencido</span> <b>{pesos(data.overdue)}</b></a></li>
          <li>
            <a href={`#dinero/cierres/mes/${data.month.from.slice(0, 7)}`}>
              <span>Resultado de {month}{data.month.total < 0 && <small className="alert">Pérdida</small>}</span> <b>{pesos(data.month.total)}</b>
            </a>
          </li>
        </ul>
      )}
    </section>
  );
}

function LowStock({ data }: { data: Data }) {
  return (
    <section aria-labelledby="home-stock">
      <h2 id="home-stock"><Icon d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9" />Stock bajo</h2>
      {!data.low.length ? (
        <p className="home-nothing">{data.noProducts ? "Registra tus productos en Inventario para saber cuándo surtir." : "Ningún producto con existencia baja."}</p>
      ) : (
        <>
          <ul className="home-rows home-stock">
            {data.low.map((p) => (
              <li key={p.id}>
                <a href={`#producto/${p.id}`}><span>{p.description}</span> <b>Quedan {p.stock}<small>mínimo {p.minimum}</small></b></a>
              </li>
            ))}
          </ul>
          <a className="home-more" href={PRODUCT_LISTS.low}>Ver en Inventario ({data.lowCount})</a>
        </>
      )}
    </section>
  );
}
