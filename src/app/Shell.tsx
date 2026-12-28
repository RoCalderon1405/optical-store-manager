/** What is seen once unlocked: the header, Inicio, the agenda, the patients, the sales, the inventory, the money, Configuración and Respaldo, each with its address. */
import { type MouseEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../common/Button";
import { Dialog } from "../common/Dialog";
import type { Nav } from "../common/nav";
import { notify } from "../common/Toast";
import type { Database } from "../core/database/connection";
import type { Keys } from "../core/encryption/encryption";
import { DRIVE_SCOPE, forgetToken, hasPermission } from "../core/google/auth";
import { createDrive } from "../core/google/drive";
import { Backup } from "../modules/backup/screens/Backup";
import { createBackupSession } from "../modules/backup/use-cases";
import { Home } from "../modules/dashboard/screens/Home";
import { ExamForm } from "../modules/exams/screens/ExamForm";
import { ExamSection, ExamValue } from "../modules/exams/screens/ExamSection";
import { registrationLink } from "../modules/patients/registration";
import { FeeSettings } from "../modules/sales/screens/FeeSettings";
import { PatientSales } from "../modules/sales/screens/PatientSales";
import { ProgressValue } from "../modules/sales/screens/ProgressValue";
import { Sales } from "../modules/sales/screens/Sales";
import { Cash } from "../modules/closings/screens/Cash";
import { Closings } from "../modules/closings/screens/Closings";
import { Money } from "../modules/expenses/screens/Money";
import { Inventory } from "../modules/inventory/screens/Inventory";
import { Patients } from "../modules/patients/screens/Patients";
import type { Store } from "../modules/store/domain";
import { BrandMark } from "../modules/store/screens/BrandMark";
import { Appointments } from "../modules/appointments/screens/Appointments";
import { AppointmentValue } from "../modules/appointments/screens/AppointmentValue";
import { ExpenseValue, FixedExpenseValue } from "../modules/expenses/screens/ExpenseValue";
import { ProductValue } from "../modules/inventory/screens/ProductValue";
import { BrandValue } from "../modules/store/screens/BrandValue";
import { Settings } from "../modules/store/screens/Settings";
import { loadStore } from "../modules/store/use-cases";
import { BackupNotices } from "./BackupNotices";
import { backOr, go, leave, replace } from "./history";
import { applyUpdate, UpdateNotice } from "./offline";
import { AGENDA, BACKUP, INVENTORY, isAgendaRoute, isClosingsRoute, isInventoryRoute, isMoneyRoute, isSalesRoute, MONEY, parseRoute, PATIENTS, readRoute, SALES, SETTINGS } from "./routes";

export function Shell({ database, keys, onKeys, store, onStore, lock }: {
  database: Database;
  keys: Keys;
  onKeys: (keys: Keys) => void;
  store: Store;
  onStore: (store: Store) => void;
  lock: () => void;
}) {
  const [session] = useState(() => createBackupSession({ database, keys, onKeys, drive: createDrive(), permitted: () => hasPermission(DRIVE_SCOPE), forget: forgetToken }));
  const status = useSyncExternalStore(session.subscribe, session.status);
  /** Grows when a backup brought data: what is on screen is read again. */
  const [version, setVersion] = useState(0);
  const [route, setRoute] = useState(readRoute);
  /** Typed in the search of Inicio, on its way to Pacientes. Never in the address. */
  const [query, setQuery] = useState("");
  const onQueryTaken = useCallback(() => setQuery(""), []);
  /** What to do if the person accepts losing what was not saved. */
  const [leaving, setLeaving] = useState<() => void>();
  const dirty = useRef(false);
  /** Configuración has two forms: the store's and the fees'. */
  const feesDirty = useRef(false);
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
  const onFeesDirty = useCallback((value: boolean) => { feesDirty.current = value; }, []);
  const unsaved = useCallback(() => dirty.current || feesDirty.current, []);
  /** Runs `action` now, or after asking if there are unsaved changes. */
  const guard = (action: () => void) => (unsaved() ? setLeaving(() => action) : action());
  const home = () => backOr("", go);
  /** Back to the list of a section, with the filter it had if it is the entry behind. */
  const backToList = (page: "sales" | "inventory", hash: string) =>
    (parseRoute(history.state.from ?? "?")?.page === page ? history.back() : go(hash));
  const inventoryHome = () => backToList("inventory", INVENTORY);
  const salesHome = () => backToList("sales", SALES);
  const patientsHome = () => backOr(PATIENTS, go);
  const nav: Nav = { go, replace, leave, guard, home: patientsHome, saved: (hash) => backOr(hash, replace) };
  const sales = isSalesRoute(route);
  const inventory = isInventoryRoute(route);
  const money = isMoneyRoute(route);
  const agenda = isAgendaRoute(route);
  const patients = !agenda && !sales && !inventory && !money && !settings && !backup && route.page !== "home";

  useEffect(() => {
    // The browser has already moved: with unsaved changes, undo the jump and ask.
    const moved = () => {
      const to: number = history.state.i;
      if (unsaved() && to !== shown.current) {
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
    const unload = (e: BeforeUnloadEvent) => { if (unsaved()) e.preventDefault(); };
    addEventListener("popstate", moved);
    addEventListener("beforeunload", unload);
    return () => { removeEventListener("popstate", moved); removeEventListener("beforeunload", unload); };
  }, [unsaved]);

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

  const setupNotice = store.name === null && (
    <div className="setup-notice">
      <h2>Configura tu óptica</h2>
      <p>Pon el nombre, el logo y los colores.</p>
      <Button onClick={() => guard(() => go(SETTINGS))}>Ir a Configuración</Button>
    </div>
  );

  const brandHome = (e: MouseEvent) => { e.preventDefault(); if (route.page !== "home") guard(home); };
  const openSettings = () => { if (!settings) guard(() => go(SETTINGS)); };

  return (
    <div className="shell">
      <header>
        <a href="." className="shell-brand" onClick={brandHome} aria-label={`${store.name ?? "Gestor óptica"}, inicio`} aria-current={route.page === "home" ? "page" : undefined}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-5h4v5" /></svg>
          <BrandMark store={store} />
        </a>
        {/* The sections get their own row where they do not fit beside the rest; more will come. */}
        <nav aria-label="Secciones">
          <button type="button" onClick={() => { if (location.hash !== AGENDA) guard(() => backOr(AGENDA, go)); }} aria-current={agenda ? "page" : undefined}>Agenda</button>
          <button type="button" onClick={() => { if (route.page !== "patients") guard(patientsHome); }} aria-current={patients ? "page" : undefined}>Pacientes</button>
          <button type="button" onClick={() => { if (route.page !== "sales") guard(salesHome); }} aria-current={sales ? "page" : undefined}>Ventas</button>
          <button type="button" onClick={() => { if (route.page !== "inventory") guard(inventoryHome); }} aria-current={inventory ? "page" : undefined}>Inventario</button>
          <button type="button" onClick={() => { if (route.page !== "expenses") guard(() => backOr(MONEY, go)); }} aria-current={money ? "page" : undefined}>Dinero</button>
        </nav>
        <div className="shell-tools">
          <button type="button" onClick={openSettings} aria-current={settings ? "page" : backup ? "true" : undefined}>Configuración</button>
          <button type="button" onClick={() => guard(lock)}>Bloquear</button>
        </div>
      </header>
      <UpdateNotice onUpdate={update} />
      <BackupNotices status={status} backup={backup} onBackup={() => guard(() => go(BACKUP))} />
      {route.page === "settings" ? (
        <main className="page">
          <Button variant="text" className="back" onClick={() => guard(() => leave(""))}>‹ Volver</Button>
          <h1 ref={heading} tabIndex={-1}>Configuración</h1>
          <Settings database={database} store={store} onSaved={onStore} onDirty={onDirty} onBackup={() => guard(() => go(BACKUP))} />
          <FeeSettings database={database} version={version} onDirty={onFeesDirty} />
        </main>
      ) : route.page === "backup" ? (
        <main className="page">
          <Button variant="text" className="back" onClick={() => guard(() => leave(""))}>‹ Volver</Button>
          <h1 ref={heading} tabIndex={-1}>Respaldo</h1>
          <Backup database={database} session={session} onDirty={onDirty}
            views={{ exam: (value) => <ExamValue value={value} />, product: (value) => <ProductValue value={value} />, progress: (value) => <ProgressValue value={value} />, expense: (value) => <ExpenseValue value={value} />, fixed: (value) => <FixedExpenseValue value={value} />, appointment: (value) => <AppointmentValue value={value} />, brand: (value) => <BrandValue value={value} /> }}
            onMerged={() => {
              setVersion((n) => n + 1);
              // Only the looks: if they cannot be read now, the next start shows them.
              loadStore(database).then(onStore, () => {});
            }} />
        </main>
      ) : isAgendaRoute(route) ? (
        <Appointments database={database} store={store} version={version} page={route.page} id={route.id} date={route.date} nav={nav} onDirty={onDirty} />
      ) : isSalesRoute(route) ? (
        <Sales database={database} store={store} version={version} page={route.page} id={route.id} filter={route.filter} nav={{ ...nav, home: salesHome }} onDirty={onDirty} />
      ) : isClosingsRoute(route) ? (
        route.page.startsWith("cash")
          ? <Cash database={database} version={version} page={route.page} nav={nav} onDirty={onDirty} />
          : <Closings database={database} version={version} page={route.page} id={route.id} nav={nav} />
      ) : isMoneyRoute(route) ? (
        <Money database={database} version={version} page={route.page} id={route.id} nav={{ ...nav, home: () => backOr(route.page.startsWith("fixed") ? `${MONEY}/fijos` : MONEY, go) }} onDirty={onDirty} />
      ) : isInventoryRoute(route) ? (
        <Inventory database={database} version={version} page={route.page} id={route.id} filter={route.filter} nav={{ ...nav, home: inventoryHome }} onDirty={onDirty} />
      ) : route.page === "home" ? (
        <Home database={database} version={version} lastBackup={status.last?.time} notice={setupNotice} go={go}
          onSearch={(typed) => { setQuery(typed); go(PATIENTS); }} />
      ) : (
        <Patients database={database} version={version} page={route.page} id={route.id} examId={route.examId} nav={nav} onDirty={onDirty} invite={invite} onSetup={openSettings} query={query} onQueryTaken={onQueryTaken} exams={(patient) => {
          const record = `#paciente/${patient.id}`;
          return route.page === "exam" ? (
            <ExamForm key={`${patient.id}-${route.examId}`} database={database} patient={patient} examId={route.examId} onDirty={onDirty} guard={guard}
              onSaved={() => nav.saved(record)} onCancel={() => guard(() => leave(record))} onBack={() => nav.saved(record)} />
          ) : (
            <ExamSection key={patient.id} database={database} version={version} patientId={patient.id} onNew={() => go(`${record}/examen-nuevo`)} onEdit={(examId) => go(`${record}/examen/${examId}`)} />
          );
        }} sales={(patient) => (
          <PatientSales key={patient.id} database={database} version={version} patientId={patient.id} onNew={() => go(`#venta-nueva/${patient.id}`)} />
        )} notice={setupNotice} />
      )}
      <Dialog open={!!leaving} onClose={() => setLeaving(undefined)} title="¿Salir sin guardar?">
        <p>Perderás los cambios que no has guardado.</p>
        <div className="shell-choices">
          <Button onClick={() => setLeaving(undefined)}>Seguir editando</Button>
          <Button variant="solid" onClick={() => { dirty.current = false; feesDirty.current = false; setLeaving(undefined); leaving?.(); }}>Salir sin guardar</Button>
        </div>
      </Dialog>
    </div>
  );
}
