/** The agenda of a day or of a week, as lists in time order. */
import { useCallback, useEffect, useRef } from "react";
import { Button } from "../../../common/Button";
import { dayName, rangeName } from "../../../common/dates";
import type { Nav } from "../../../common/nav";
import { useRead } from "../../../common/useRead";
import { useToday } from "../../../common/useToday";
import type { Database } from "../../../core/database/connection";
import { beside, weekOf } from "../../closings/domain";
import { endOf, overlapping, takesTime } from "../domain";
import { type ListedAppointment, listAppointments } from "../use-cases";
import { PendingInvitations } from "./Invitations";
import { dayAddress, newAddress, UNREADABLE, weekAddress } from "./words";

const dayOf = (date: string) => ({ from: date, to: date });
const daysOf = (from: string) => Array.from({ length: 7 }, (_, i) => new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10));

export function Agenda({ database, version, week, date, nav }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  week: boolean;
  /** A day of what is seen; without it, today. */
  date?: string;
  nav: Nav;
}) {
  const now = useToday();
  const day = date ?? now;
  const periodOf = week ? weekOf : dayOf;
  const { from, to } = periodOf(day);
  const { previous, next } = beside(periodOf, { from, to });

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { window.scrollTo(0, 0); heading.current?.focus(); }, [week]);

  // `version` is not used inside: it makes a merge read again.
  const read = useCallback(() => listAppointments(database, from, to), [database, from, to, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, failed, retry } = useRead(read, `${week}/${date ?? ""}`);

  const goTo = (start: string) => nav.go(week ? weekAddress(start) : dayAddress(start, now));
  const book = () => nav.go(newAddress(week ? now : day, now));
  const clashing = overlapping(data?.values ?? []);
  const rows = (values: ListedAppointment[]) => (
    <ul className="agenda-rows">
      {values.map((a) => (
        <li key={a.id}>
          <a href={`#cita/${a.id}`} className={takesTime(a.status) ? undefined : "agenda-off"}>
            <span className="agenda-time"><b>{a.start}</b> <span>a {endOf(a)}</span></span>
            <span className="agenda-text">
              <b>{a.patientName}</b>
              {a.reason && <span>{a.reason}</span>}
              <span className="ui-tag agenda-status" data-tone={{ Programada: "info", Atendida: "ok", "No asistió": "warn", Cancelada: "alert" }[a.status]}>{a.status}</span>
              {clashing.includes(a) && <strong>Se encima con otra cita</strong>}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <main className="page agenda" data-view={week ? "week" : "day"}>
      <nav className="subnav" aria-label="Vista de la agenda">
        <button type="button" aria-current={week ? undefined : "page"} onClick={() => { if (week) nav.go(dayAddress(from <= now && now <= to ? now : from, now)); }}>Día</button>
        <button type="button" aria-current={week ? "page" : undefined} onClick={() => { if (!week) nav.go(weekAddress(day)); }}>Semana</button>
      </nav>
      <div className="agenda-head">
        <h1 ref={heading} tabIndex={-1}>Agenda</h1>
        <Button variant="solid" onClick={book}>Nueva cita</Button>
      </div>
      <PendingInvitations database={database} version={version} />
      <h2 className="agenda-period" aria-live="polite">
        {week ? rangeName(from, to) : day === now ? `Hoy: ${dayName(day).toLowerCase()}` : dayName(day)}
      </h2>
      <div className="agenda-actions">
        <Button onClick={() => goTo(previous.from)}>‹ Anterior</Button>
        <Button onClick={() => { const hash = week ? weekAddress(now) : "#agenda"; if (location.hash !== hash) nav.go(hash); }}>Hoy</Button>
        <Button onClick={() => goTo(next.from)}>Siguiente ›</Button>
      </div>
      {failed ? (
        <>
          <p role="alert" className="mt-4">No se pudo leer la agenda.</p>
          <Button className="mt-4" onClick={retry}>Reintentar</Button>
        </>
      ) : !data ? <p role="status" className="mt-4">Cargando…</p> : (
        <>
          {data.unreadable > 0 && <p role="alert" className="ui-warning mt-4">{UNREADABLE(data.unreadable)}</p>}
          {week ? (
            <div className="agenda-week">
              {daysOf(from).map((each) => {
                const values = data.values.filter((a) => a.date === each);
                return (
                  <section key={each} aria-label={dayName(each)} data-today={each === now || undefined}>
                    <h3>
                      <a href={dayAddress(each, now)}>{dayName(each).replace(/ de \S+ de \d{4}$/, "")}<span aria-hidden="true"> ›</span></a>
                      {each === now && <span className="agenda-today">Hoy</span>}
                    </h3>
                    {values.length ? rows(values) : <p className="agenda-nothing">Sin citas</p>}
                  </section>
                );
              })}
            </div>
          ) : data.values.length ? rows(data.values) : (
            <div className="agenda-empty">
              <p>No hay citas este día.</p>
              <Button className="mt-4" onClick={book}>Agendar una cita</Button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
