/** Opening without internet: registers the service worker and offers new versions. Only for the app's own page. */
import { useSyncExternalStore } from "react";
import { Button } from "../common/Button";

let registration: ServiceWorkerRegistration | undefined;
let newVersion = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const announce = () => { newVersion = true; listeners.forEach((l) => l()); };

/** Without it (private window, old browser) the app works the same, only not without internet. */
export async function registerOffline() {
  if (location.pathname !== "/") return;
  try {
    const found = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    registration = found;
    const follow = (worker: ServiceWorker | null) => worker?.addEventListener("statechange", () => {
      // The first install is not a new version.
      if (worker.state === "installed" && found.active && found.active !== worker) announce();
    });
    if (found.waiting && found.active) announce();
    follow(found.installing);
    found.addEventListener("updatefound", () => follow(found.installing));
    const check = () => { if (document.visibilityState === "visible") found.update().catch(() => {}); }; // fails offline
    document.addEventListener("visibilitychange", check);
    check();
  } catch {
    // Nothing to do or to tell.
  }
}

/** Activates the waiting version and reloads this page only. */
export function applyUpdate() {
  const worker = registration?.waiting;
  if (!worker) return location.reload(); // already activated from another page
  worker.addEventListener("statechange", () => { if (worker.state === "activated") location.reload(); });
  worker.postMessage("skipWaiting");
}

export function UpdateNotice({ onUpdate = applyUpdate }: { onUpdate?: () => void }) {
  const available = useSyncExternalStore(subscribe, () => newVersion);
  if (!available) return null;
  return (
    <div className="shell-notice" role="status">
      <p>Hay una versión nueva</p>
      <Button onClick={onUpdate}>Actualizar</Button>
    </div>
  );
}
