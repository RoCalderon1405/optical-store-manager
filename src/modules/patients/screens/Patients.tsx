/** Searching is first. From 980px the list stays beside the detail; below that each one is a page. */
import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../../../common/Button";
import type { Database } from "../../../core/database/connection";
import { showPhone } from "../../../shared/validation";
import { type Patient, searchPatients } from "../domain";
import { listPatients } from "../use-cases";
import { PatientForm } from "./PatientForm";
import { PatientRecord } from "./PatientRecord";
import type { Invite } from "./RegistrationTools";
import "./patients.css";

/** How to move between addresses; the app owns the history. */
export type Nav = {
  go: (hash: string) => void;
  replace: (hash: string) => void;
  leave: (fallback: string) => void;
  home: () => void;
  saved: (record: string) => void;
  guard: (action: () => void) => void;
};

const wideQuery = window.matchMedia("(min-width: 980px)");
const onWideChange = (changed: () => void) => {
  wideQuery.addEventListener("change", changed);
  return () => wideQuery.removeEventListener("change", changed);
};
const useWide = () => useSyncExternalStore(onWideChange, () => wideQuery.matches);

/** Rows drawn at a time: all 5,000 took over a second on a slowed processor. */
const PAGE = 100;

export function Patients({ database, version, page, id, examId, exams, notice, invite, onSetup, nav, onDirty }: {
  database: Database;
  /** Grows when data came from a backup. */
  version: number;
  page: "home" | "new" | "record" | "edit" | "exam";
  id?: string;
  /** Absent for a new exam. */
  examId?: string;
  /** The exams of the patient on screen: inside the record, or their form on the "exam" page. */
  exams: (patient: Patient) => ReactNode;
  notice: ReactNode;
  /** The registration link of the store, offered when registering. */
  invite: Invite;
  onSetup: () => void;
  nav: Nav;
  onDirty: (dirty: boolean) => void;
}) {
  const wide = useWide();
  const [list, setList] = useState<Patient[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const type = (text: string) => { setQ(text); setLimit(PAGE); };
  /** What a new form starts with; `n` makes each request a clean form. */
  const [seed, setSeed] = useState({ n: 0, name: "", phone: "" });
  const panel = useRef<HTMLElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  /** Where the list was on a phone, and who was last opened from it. */
  const place = useRef(0);
  const opened = useRef<string>(undefined);

  useEffect(() => {
    listPatients(database).then(setList, () => setFailed(true));
  }, [database, attempt, version]);

  useEffect(() => {
    const scrolled = () => { if (!wideQuery.matches && !panel.current?.hidden) place.current = window.scrollY; };
    addEventListener("scroll", scrolled);
    return () => removeEventListener("scroll", scrolled);
  }, []);

  const found = useMemo(() => searchPatients(q, list ?? []), [q, list]);
  // The open person is drawn even if they are further down.
  const shown = Math.max(limit, found.findIndex((p) => p.id === id) + 1);
  const rows = useMemo(() => (
    <ul className="people">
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

  const ready = !!list;
  const form = page === "new" ? `new-${seed.n}` : page === "edit" ? `edit-${id}` : page === "exam" ? `exam-${examId}` : "";
  // Opening someone further down leaves the list drawn that far, so their row is there to go back to.
  const view = ready ? `${page}-${id}-${form}` : "";
  const [drawnFor, setDrawnFor] = useState("");
  if (view !== drawnFor) {
    setDrawnFor(view);
    if (view && id && shown > limit) setLimit(shown);
  }
  // Each page change moves the focus to its heading, without taking it from the search or the list.
  useLayoutEffect(() => {
    if (!ready) return;
    const active = document.activeElement;
    const inList = !!active && !!panel.current?.contains(active) && (active === search.current || active.matches(".people a"));
    const link = opened.current ? panel.current?.querySelector<HTMLElement>(`a[href="#paciente/${opened.current}"]`) : null;
    if (id) opened.current = id;
    // Asked here and not taken from `wide`: resizing is not a page change.
    const wide = wideQuery.matches;
    // Opening someone from a link or an address must also show them in the list.
    if (wide && id) panel.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    if (wide && inList && (page === "home" || page === "record")) return;
    if (page === "home") {
      if (wide) return search.current?.focus();
      window.scrollTo(0, place.current);
      (link ?? panel.current?.querySelector<HTMLElement>("h1"))?.focus({ preventScroll: true });
    } else {
      window.scrollTo(0, 0);
      detail.current?.querySelector("h1")?.focus({ preventScroll: true });
    }
  }, [ready, page, id, form]);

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
    if (page === "home") return (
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
    if (page === "record") return <PatientRecord patient={patient!} wide={wide} onBack={nav.home} onEdit={() => nav.go(`#paciente/${id}/editar`)}>{exams(patient!)}</PatientRecord>;
    if (page === "exam") return exams(patient!);
    return (
      <PatientForm key={form} database={database} patient={page === "edit" ? patient : undefined} seed={seed} invite={invite} onSetup={onSetup} list={list} onDirty={onDirty} onSaved={saved} onRead={keep}
        onCancel={() => nav.guard(() => nav.leave(id ? `#paciente/${id}` : ""))}
        onOpen={(other) => nav.guard(() => nav.replace(`#paciente/${other}`))} />
    );
  };

  return (
    <main className="patients">
      <section className="panel" ref={panel} hidden={!wide && page !== "home"} aria-label="Lista de pacientes">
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
              {found.length > shown && <Button className="more" onClick={() => setLimit(shown + PAGE)}>Mostrar más</Button>}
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
      {(wide || page !== "home") && <div className="detail" key={`${page}-${id}-${form}`} ref={detail}>{content()}</div>}
    </main>
  );
}
