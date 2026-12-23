/** What is seen once unlocked: the header, the home and Configuración. */
import { type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../common/Button";
import { Dialog } from "../common/Dialog";
import type { Database } from "../core/database/connection";
import type { Store } from "../modules/store/domain";
import { BrandMark } from "../modules/store/screens/BrandMark";
import { Settings } from "../modules/store/screens/Settings";

const SETTINGS = "#configuracion";
const inSettings = () => location.hash === SETTINGS;

export function Shell({ database, store, onStore, lock }: { database: Database; store: Store; onStore: (store: Store) => void; lock: () => void }) {
  const [settings, setSettings] = useState(inSettings);
  /** What to do if the person accepts losing what was not saved. */
  const [leaving, setLeaving] = useState<() => void>();
  const dirty = useRef(false);
  /** Set while going back to Configuración to ask before leaving it. */
  const returning = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const onDirty = useCallback((value: boolean) => { dirty.current = value; }, []);
  const open = () => {
    if (settings) return;
    history.pushState({ fromHome: true }, "", SETTINGS);
    setSettings(true);
  };
  const goHome = () => {
    // Without a home entry behind (the app was opened here), going back would leave the app.
    if (history.state?.fromHome) return history.back();
    history.replaceState(null, "", location.pathname);
    setSettings(false);
  };
  /** Runs `action` now, or after asking if there are unsaved changes. */
  const guard = (action: () => void) => (dirty.current ? setLeaving(() => action) : action());

  useEffect(() => {
    // The back button has already moved: with unsaved changes, go forward again and ask.
    // shortcut: assumes a single step back; a longer jump from the history menu is not asked about.
    const moved = () => {
      if (!inSettings() && dirty.current) {
        returning.current = true;
        history.forward();
        return;
      }
      if (returning.current) {
        returning.current = false;
        setLeaving(() => () => history.back());
      }
      setSettings(inSettings());
    };
    const unload = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    addEventListener("popstate", moved);
    addEventListener("beforeunload", unload);
    return () => { removeEventListener("popstate", moved); removeEventListener("beforeunload", unload); };
  }, []);

  useEffect(() => { heading.current?.focus(); window.scrollTo(0, 0); }, [settings]);
  // The browser bar follows the header, which only exists here.
  useEffect(() => { window.theme.apply(); return () => { queueMicrotask(window.theme.apply); }; }, [store]);

  const home = (e: MouseEvent) => { e.preventDefault(); if (settings) guard(goHome); };

  return (
    <div className="shell">
      <header>
        <a href="." className="shell-brand" onClick={home} aria-label={`${store.name ?? "Gestor óptica"}, inicio`}><BrandMark store={store} /></a>
        <nav aria-label="Secciones">
          <button type="button" onClick={open} aria-current={settings ? "page" : undefined}>Configuración</button>
          <button type="button" onClick={() => guard(lock)}>Bloquear</button>
        </nav>
      </header>
      <main>
        {settings ? (
          <>
            <Button variant="text" className="back" onClick={() => guard(goHome)}>‹ Volver</Button>
            <h1 ref={heading} tabIndex={-1}>Configuración</h1>
            <Settings database={database} store={store} onSaved={onStore} onDirty={onDirty} />
          </>
        ) : store.name === null ? (
          <>
            <h1 ref={heading} tabIndex={-1}>Configura tu óptica</h1>
            <p>Pon el nombre, el logo y los colores de tu óptica.</p>
            <Button variant="solid" className="mt-6" onClick={open}>Ir a Configuración</Button>
          </>
        ) : (
          <>
            <h1 ref={heading} tabIndex={-1}>Sigue: tus pacientes</h1>
            <p>Pronto podrás registrarlos y buscarlos aquí.</p>
          </>
        )}
      </main>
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
