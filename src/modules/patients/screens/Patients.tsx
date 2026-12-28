/** Searching is first. */
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import { Button } from "../../../common/Button";
import "../../../common/list-detail.css";
import type { Nav } from "../../../common/nav";
import { useListDetail } from "../../../common/useListDetail";
import type { Database } from "../../../core/database/connection";
import { showPhone } from "../../../shared/validation";
import { type Patient, searchPatients } from "../domain";
import { listPatients } from "../use-cases";
import { PatientForm } from "./PatientForm";
import { PatientRecord } from "./PatientRecord";
import type { Invite } from "./RegistrationTools";
import "./patients.css";

export function Patients({ database, version, page, id, examId, exams, sales, notice, invite, onSetup, nav, onDirty, query, onQueryTaken }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  page: "patients" | "new" | "record" | "edit" | "exam";
  id?: string;
  /** Absent for a new exam. */
  examId?: string;
  /** The exams of the patient on screen: inside the record, or their form on the "exam" page. */
  exams: (patient: Patient) => ReactNode;
  /** Their sales, inside the record. */
  sales: (patient: Patient) => ReactNode;
  notice: ReactNode;
  /** The registration link of the store, offered when registering. */
  invite: Invite;
  onSetup: () => void;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
  /** What was typed in the search of Inicio; taken once. */
  query: string;
  onQueryTaken: () => void;
}) {
  const [list, setList] = useState<Patient[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState(query);
  useEffect(() => onQueryTaken(), [onQueryTaken]);
  /** What a new form starts with; `n` makes each request a clean form. */
  const [seed, setSeed] = useState({ n: 0, name: "", phone: "" });

  useEffect(() => {
    listPatients(database).then(setList, () => setFailed(true));
  }, [database, attempt, version]);

  const found = useMemo(() => searchPatients(q, list ?? []), [q, list]);
  const form = page === "new" ? `new-${seed.n}` : page === "edit" ? `edit-${id}` : page === "exam" ? `exam-${examId}` : "";
  const { wide, panel, detail, search, shown, more, restart } = useListDetail({
    ready: !!list, page, id, form, base: "#paciente/", index: found.findIndex((p) => p.id === id),
    atList: page === "patients", keepsList: page === "patients" || page === "record",
  });
  const type = (text: string) => { setQ(text); restart(); };
  const rows = useMemo(() => (
    <ul className="people rows">
      {found.slice(0, shown).map((p) => (
        <li key={p.id}>
          <a href={`#paciente/${p.id}`} aria-current={p.id === id ? "true" : undefined}>
            <b>{p.name}</b>
            <span className="meta">{showPhone(p.phone) || "Sin teléfono"}</span>
          </a>
        </li>
      ))}
    </ul>
  ), [found, id, shown]);

  const register = (name = "", phone = "") => nav.guard(() => {
    setSeed((s) => ({ n: s.n + 1, name, phone }));
    if (page !== "new") nav.go("#paciente-nuevo");
  });
  const registerTyped = () => {
    const typed = q.trim();
    if (/\p{L}/u.test(typed) || !/\d/.test(typed)) register(typed);
    else register("", typed);
  };
  const openFirst = (e: FormEvent) => {
    e.preventDefault();
    if (found[0] && found[0].id !== id) nav.go(`#paciente/${found[0].id}`);
  };
  const keep = (patient: Patient) => setList((all = []) => [...all.filter((p) => p.id !== patient.id), patient]);
  const saved = (patient: Patient, stillOpen: boolean) => {
    keep(patient);
    // If the form is already gone, the unsaved flag belongs to whatever is open now.
    if (!stillOpen) return;
    onDirty(false);
    if (page === "new") nav.replace(`#paciente/${patient.id}`);
    else nav.saved(`#paciente/${patient.id}`);
  };

  const patient = id ? list?.find((p) => p.id === id) : undefined;
  const Heading = wide ? "h2" : "h1";

  const content = () => {
    if (!list) return null;
    if (page === "patients") return (
      <div className="invite">
        <h1 tabIndex={-1}>{list.length ? "Elige a un paciente" : "Registra a tu primer paciente"}</h1>
        <p>{list.length ? "Búscalo o tócalo en la lista." : "Usa el botón «Nuevo paciente»."}</p>
      </div>
    );
    if (page !== "new" && !patient) return (
      <div>
        <h1 tabIndex={-1}>No encontramos a ese paciente</h1>
        <Button className="mt-4" onClick={nav.home}>Ver pacientes</Button>
      </div>
    );
    if (page === "record") return <PatientRecord patient={patient!} wide={wide} onBack={nav.home} onEdit={() => nav.go(`#paciente/${id}/editar`)} onBook={() => nav.go(`#cita-nueva/${id}`)}>{exams(patient!)}{sales(patient!)}</PatientRecord>;
    if (page === "exam") return exams(patient!);
    return (
      <PatientForm key={form} database={database} patient={page === "edit" ? patient : undefined} seed={seed} invite={invite} onSetup={onSetup} list={list} onDirty={onDirty} onSaved={saved} onRead={keep}
        onCancel={() => nav.guard(() => nav.leave(id ? `#paciente/${id}` : "#pacientes"))}
        onOpen={(other) => nav.guard(() => nav.replace(`#paciente/${other}`))} />
    );
  };

  return (
    <main className="split patients">
      <section className="panel" ref={panel} hidden={!wide && page !== "patients"} aria-label="Lista de pacientes">
        {notice}
        <div className="panel-top">
          <form role="search" onSubmit={openFirst}>
            <input ref={search} type="search" spellCheck={false} autoComplete="off" enterKeyHint="go" aria-label="Buscar por nombre o teléfono" placeholder="Nombre o teléfono…" value={q} onChange={(e) => type(e.target.value)} />
          </form>
          <Button onClick={() => register()}>Nuevo paciente</Button>
        </div>
        <div className="count">
          <Heading tabIndex={-1}>Pacientes {list && <span>{found.length}</span>}</Heading>
          {q && <button type="button" onClick={() => { type(""); search.current?.focus(); }}>Ver a todos</button>}
        </div>
        <div className="results">
          {failed ? (
            <div className="empty">
              <p role="alert">No se pudieron leer los pacientes.</p>
              <Button className="mt-4" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>Reintentar</Button>
            </div>
          ) : !list ? <p role="status" className="empty">Cargando…</p> : found.length ? (
            <>
              {rows}
              {found.length > shown && <Button className="more" onClick={more}>Mostrar más</Button>}
            </>
          ) : list.length ? (
            <div className="empty">
              <p role="status"><b>Nadie coincide con “{q.trim()}”.</b></p>
              <p>Revisa cómo lo escribiste o regístralo.</p>
              <Button variant="solid" className="mt-4" onClick={registerTyped}>Registrar paciente nuevo</Button>
            </div>
          ) : <p className="empty">Todavía no hay pacientes. Registra al primero con «Nuevo paciente».</p>}
        </div>
      </section>
      {(wide || page !== "patients") && <div className="detail" key={`${page}-${id}-${form}`} ref={detail}>{content()}</div>}
    </main>
  );
}
