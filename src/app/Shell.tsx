/** What is seen once unlocked: the header, the patients, Configuración and Respaldo, each with its address. */
import { type MouseEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../common/Button";
import { Dialog } from "../common/Dialog";
import { notify } from "../common/Toast";
import type { Database } from "../core/database/connection";
import type { Keys } from "../core/encryption/encryption";
import { DRIVE_SCOPE, forgetToken, hasPermission, isConfigured } from "../core/google/auth";
import { createDrive } from "../core/google/drive";
import { Backup } from "../modules/backup/screens/Backup";
import { createBackupSession } from "../modules/backup/use-cases";
import { ExamForm } from "../modules/exams/screens/ExamForm";
import { ExamSection, ExamValue } from "../modules/exams/screens/ExamSection";
import { registrationLink } from "../modules/patients/registration";
import { type Nav, Patients } from "../modules/patients/screens/Patients";
import type { Store } from "../modules/store/domain";
import { BrandMark } from "../modules/store/screens/BrandMark";
import { BrandValue } from "../modules/store/screens/BrandValue";
import { Settings } from "../modules/store/screens/Settings";
import { loadStore } from "../modules/store/use-cases";
import { backOr, go, leave, replace } from "./history";
import { applyUpdate, UpdateNotice } from "./offline";

const SETTINGS = "#configuracion";
const BACKUP = "#respaldo";
const PATIENT = /^#paciente\/([0-9a-f-]{36})(?:\/(editar|examen-nuevo|examen\/([0-9a-f-]{36})))?$/;

type Route = { page: "home" | "new" | "settings" | "backup"; id?: undefined; examId?: undefined } | { page: "record" | "edit" | "exam"; id: string; examId?: string };

function readRoute(): Route {
  const { hash } = location;
  if (hash === SETTINGS) return { page: "settings" };
  if (hash === BACKUP) return { page: "backup" };
  if (hash === "#paciente-nuevo") return { page: "new" };
  const patient = PATIENT.exec(hash);
  if (patient) {
    const [, id, rest, examId] = patient;
    return { page: !rest ? "record" : rest === "editar" ? "edit" : "exam", id: id!, examId };
  }
  if (hash) history.replaceState(history.state, "", location.pathname);
  return { page: "home" };
}

export function Shell({ database, keys, onKeys, store, onStore, lock }: {
  database: Database;
  keys: Keys;
  onKeys: (keys: Keys) => void;
  store: Store;
  onStore: (store: Store) => void;
  lock: () => void;
}) {
  const [session] = useState(() => createBackupSession({ database, keys, onKeys, drive: createDrive(), permitted: () => hasPermission(DRIVE_SCOPE), forget: forgetToken }));
  const { newer, overdue, unstored, connected } = useSyncExternalStore(session.subscribe, session.status);
  /** Grows when a backup brought data: what is on screen is read again. */
  const [version, setVersion] = useState(0);
  const [route, setRoute] = useState(readRoute);
  /** What to do if the person accepts losing what was not saved. */
  const [leaving, setLeaving] = useState<() => void>();
  const dirty = useRef(false);
  /** Number of the history entry on screen. */
  const shown = useRef<number>(history.state.i);
  /** While going back to the form to ask before leaving it: the jump that was made. */
  const returning = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const settings = route.page === "settings";
  const backup = route.page === "backup";

  // Locking unmounts this: the automatic backup stops and the permission is forgotten.
  useEffect(() => session.start(), [session]);

  const onDirty = useCallback((value: boolean) => { dirty.current = value; }, []);
  /** Runs `action` now, or after asking if there are unsaved changes. */
  const guard = (action: () => void) => (dirty.current ? setLeaving(() => action) : action());
  const home = () => backOr("", go);
  const nav: Nav = { go, replace, leave, guard, home, saved: (hash) => backOr(hash, replace) };

  useEffect(() => {
    // The browser has already moved: with unsaved changes, undo the jump and ask.
    const moved = () => {
      const to: number = history.state.i;
      if (dirty.current && to !== shown.current) {
        returning.current = to - shown.current;
        history.go(-returning.current);
        return;
      }
      shown.current = to;
      const jump = returning.current;
      if (jump) {
        returning.current = 0;
        setLeaving(() => () => history.go(jump));
      }
      setRoute(readRoute());
    };
    const unload = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    addEventListener("popstate", moved);
    addEventListener("beforeunload", unload);
    return () => { removeEventListener("popstate", moved); removeEventListener("beforeunload", unload); };
  }, []);

  useEffect(() => { if (settings || backup) { heading.current?.focus(); window.scrollTo(0, 0); } }, [settings, backup]);
  // The browser bar follows the header, which only exists here.
  useEffect(() => { window.theme.apply(); return () => { queueMicrotask(window.theme.apply); }; }, [store]);

  /** Reloading must not cut a backup or a merge; unsaved changes are asked about as when leaving. */
  const update = () => {
    const wait = () => notify("Termina primero el respaldo o la unión y vuelve a tocar Actualizar.");
    // On Respaldo, unsaved means a merge or its choice in progress.
    if (session.status().busy || (backup && dirty.current)) wait();
    else guard(() => (session.status().busy ? wait() : applyUpdate()));
  };

  const invite = store.name && store.phone ? {
    storeName: store.name,
    url: registrationLink(location.origin, { name: store.name, phone: store.phone, ...(store.brand && { primary: store.brand.primary, accent: store.brand.accent }) }),
  } : undefined;

  const brandHome = (e: MouseEvent) => { e.preventDefault(); if (route.page !== "home") guard(home); };
  const openSettings = () => { if (!settings) guard(() => go(SETTINGS)); };

  return (
    <div className="shell">
      <header>
        <a href="." className="shell-brand" onClick={brandHome} aria-label={`${store.name ?? "Gestor óptica"}, inicio`}><BrandMark store={store} /></a>
        <nav aria-label="Secciones">
          <button type="button" className="nav-patients" onClick={() => { if (route.page !== "home") guard(home); }} aria-current={settings || backup ? undefined : "page"}>Pacientes</button>
          <button type="button" onClick={openSettings} aria-current={settings ? "page" : backup ? "true" : undefined}>Configuración</button>
          <button type="button" onClick={() => guard(lock)}>Bloquear</button>
        </nav>
      </header>
      <UpdateNotice onUpdate={update} />
      {overdue && (
        <div className="shell-warning" role="alert">
          <p><b>{unstored ? "Tienes cambios sin respaldar." : "Llevas 3 días o más sin respaldar tus cambios."}</b> Si este dispositivo se pierde o se daña, se pierden.</p>
          {!backup && <Button variant="solid" onClick={() => guard(() => go(BACKUP))}>Respaldar ahora</Button>}
        </div>
      )}
      {newer && !backup && (
        <div className="shell-notice" role="status">
          <p>Hay datos más nuevos en tu Drive.</p>
          <Button onClick={() => guard(() => go(BACKUP))}>Ir a Respaldo</Button>
        </div>
      )}
      {/* Only the most important notice. Asking Google needs a tap, which is in Respaldo. */}
      {!backup && !overdue && !newer && connected && isConfigured() && !hasPermission(DRIVE_SCOPE) && (
        <div className="shell-notice" role="status">
          <p>El permiso de Google terminó: tus cambios ya no se respaldan solos.</p>
          <Button onClick={() => guard(() => go(BACKUP))}>Buscar cambios</Button>
        </div>
      )}
      {route.page === "settings" ? (
        <main className="page">
          <Button variant="text" className="back" onClick={() => guard(home)}>‹ Volver</Button>
          <h1 ref={heading} tabIndex={-1}>Configuración</h1>
          <Settings database={database} store={store} onSaved={onStore} onDirty={onDirty} onBackup={() => guard(() => go(BACKUP))} />
        </main>
      ) : route.page === "backup" ? (
        <main className="page">
          <Button variant="text" className="back" onClick={() => guard(() => leave(""))}>‹ Volver</Button>
          <h1 ref={heading} tabIndex={-1}>Respaldo</h1>
          <Backup database={database} session={session} onDirty={onDirty}
            views={{ exam: (value) => <ExamValue value={value} />, brand: (value) => <BrandValue value={value} /> }}
            onMerged={() => {
              setVersion((n) => n + 1);
              // Only the looks: if they cannot be read now, the next start shows them.
              loadStore(database).then(onStore, () => {});
            }} />
        </main>
      ) : (
        <Patients database={database} version={version} page={route.page} id={route.id} examId={route.examId} nav={nav} onDirty={onDirty} invite={invite} onSetup={openSettings} exams={(patient) => {
          const record = `#paciente/${patient.id}`;
          return route.page === "exam" ? (
            <ExamForm key={`${patient.id}-${route.examId}`} database={database} patient={patient} examId={route.examId} onDirty={onDirty} guard={guard}
              onSaved={() => nav.saved(record)} onCancel={() => guard(() => leave(record))} onBack={() => nav.saved(record)} />
          ) : (
            <ExamSection key={patient.id} database={database} version={version} patientId={patient.id} onNew={() => go(`${record}/examen-nuevo`)} onEdit={(examId) => go(`${record}/examen/${examId}`)} />
          );
        }} notice={store.name === null && (
          <div className="setup-notice">
            <h2>Configura tu óptica</h2>
            <p>Pon el nombre, el logo y los colores.</p>
            <Button onClick={openSettings}>Ir a Configuración</Button>
          </div>
        )} />
      )}
      <Dialog open={!!leaving} onClose={() => setLeaving(undefined)} title="¿Salir sin guardar?">
        <p>Perderás los cambios que no has guardado.</p>
        <div className="shell-choices">
          <Button onClick={() => setLeaving(undefined)}>Seguir editando</Button>
          <Button variant="solid" onClick={() => { dirty.current = false; setLeaving(undefined); leaving?.(); }}>Salir sin guardar</Button>
        </div>
      </Dialog>
    </div>
  );
}
