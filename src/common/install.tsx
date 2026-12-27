/** Installing the app on the device, and whether it can already open without internet. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "./Button";

/** Chrome and Edge only; not in TypeScript's library. */
type InstallPrompt = Event & { prompt: () => Promise<unknown> };

let offered: InstallPrompt | undefined;
let justInstalled = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const changed = () => listeners.forEach((l) => l());
// The browser may offer it before Configuración is ever opened: it is kept from the start.
if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offered = e as InstallPrompt; changed(); });
  addEventListener("appinstalled", () => { offered = undefined; justInstalled = true; changed(); });
}

const isStandalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPadOS calls itself a Mac, but with a touch screen. */
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/** There, what the browser keeps and what the installed app keeps are separate. */
export const mustInstallFirst = () => isIOS() && !isStandalone();

export function IosSteps() {
  return (
    <>
      <ol className="my-3 list-decimal pl-6 text-left">
        <li>Toca <b>Compartir</b> (el cuadro con una flecha hacia arriba).</li>
        <li>Elige <b>Agregar a inicio</b> y luego <b>Agregar</b>.</li>
        <li>Abre <b>Gestor óptica</b> desde tu pantalla de inicio.</li>
      </ol>
      <p className="ui-hint">Si no ves «Agregar a inicio», abre esta dirección en Safari.</p>
    </>
  );
}

export function InstallSection() {
  const [installed, prompt] = [
    useSyncExternalStore(subscribe, () => justInstalled),
    useSyncExternalStore(subscribe, () => offered),
  ];
  const [ready, setReady] = useState(false);
  useEffect(() => { void navigator.serviceWorker?.ready.then(() => setReady(true)); }, []);

  async function install() {
    const event = offered!;
    offered = undefined; // it only works once
    changed();
    await event.prompt().catch(() => {});
  }

  return (
    <section aria-labelledby="install">
      <h2 id="install">Instalar la app</h2>
      {isStandalone() ? <p className="note">La app ya está instalada en este dispositivo.</p>
        : installed ? <p className="note" role="status">La app quedó instalada. Ábrela desde tus aplicaciones.</p>
        : prompt ? <div className="row"><Button onClick={() => void install()}>Instalar</Button></div>
        : isIOS() ? (
          <>
            <p className="ui-warning mt-3">La app instalada empieza vacía. Antes guarda un archivo en Respaldo y, en la app instalada, elige «Ya uso la app en otro dispositivo».</p>
            <IosSteps />
          </>
        )
        : <p className="note">Abre el menú del navegador y elige «Instalar app» o «Agregar a la pantalla principal».</p>}
      <p className="ui-hint">{ready ? "Lista para abrir sin internet." : "Todavía no está lista para abrir sin internet."}</p>
    </section>
  );
}
