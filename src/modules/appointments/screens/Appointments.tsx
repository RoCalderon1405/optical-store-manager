/** The agenda: a day or a week, one appointment or its form. */
import "../../../common/list-detail.css";
import type { Nav } from "../../../common/nav";
import type { Database } from "../../../core/database/connection";
import type { Store } from "../../store/domain";
import { Agenda } from "./Agenda";
import { AppointmentForm } from "./AppointmentForm";
import { AppointmentRecord } from "./AppointmentRecord";
import "./agenda.css";

export function Appointments({ database, store, version, page, id, date, nav, onDirty }: {
  database: Database;
  store: Store;
  /** Grows when data came from a backup. */
  version: number;
  page: "agenda-day" | "agenda-week" | "appointment-new" | "appointment" | "appointment-edit";
  /** The day on "agenda" pages, the patient on "appointment-new" and the appointment on the rest. */
  id?: string;
  /** The day a new one starts with. */
  date?: string;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
}) {
  if (page === "agenda-day" || page === "agenda-week") return <Agenda database={database} version={version} week={page === "agenda-week"} date={id} nav={nav} />;
  if (page === "appointment") return <AppointmentRecord key={id} database={database} store={store} version={version} id={id!} nav={nav} onDirty={onDirty} />;
  const editing = page === "appointment-edit" ? id : undefined;
  return (
    <AppointmentForm key={`${page}-${id}-${date}`} database={database} version={version} id={editing} patientId={editing ? undefined : id} date={date} nav={nav} onDirty={onDirty} />
  );
}
