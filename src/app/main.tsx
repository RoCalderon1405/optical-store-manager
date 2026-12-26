import "./zod";
import { StrictMode, useEffect, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import "../common/common.css";
import { Button } from "../common/Button";
import { setStoreTimeZone } from "../common/dates";
import "../common/theme";
import { applyStoreColors } from "../common/storeColors";
import { Toaster } from "../common/Toast";
import { type Database, DatabaseError, openDatabase } from "../core/database/connection";
import { AccessGate } from "../modules/access/screens/AccessGate";
import { DEFAULT_PALETTE, EMPTY_STORE, type Store } from "../modules/store/domain";
import { BrandMark } from "../modules/store/screens/BrandMark";
import { loadStore } from "../modules/store/use-cases";
import { registerOffline, UpdateNotice } from "./offline";
import { Shell } from "./Shell";

applyStoreColors(DEFAULT_PALETTE);
void registerOffline();

type Status = "loading" | { database: Database; store: Store } | { error: string };

function App() {
  const [status, setStatus] = useState<Status>("loading");
  const [attempt, setAttempt] = useState(0);
  const store = typeof status === "object" && "store" in status ? status.store : undefined;

  useEffect(() => {
    openDatabase().then(
      // The brand is only looks: if it cannot be read, the app still opens with the default one.
      async (database) => setStatus({ database, store: await loadStore(database).catch(() => EMPTY_STORE) }),
      (e: unknown) => setStatus({ error: e instanceof DatabaseError ? e.message : "No se pudo abrir la app. Recárgala." }),
    );
  }, [attempt]);

  // While rendering, not in an effect: the screens below already read today() in this same render.
  if (store) setStoreTimeZone(store.timeZone);

  useLayoutEffect(() => {
    if (!store) return;
    applyStoreColors(store.brand ?? DEFAULT_PALETTE);
    document.title = store.name ?? "Gestor óptica";
  }, [store]);

  const retry = () => { setStatus("loading"); setAttempt((n) => n + 1); };

  if (status === "loading") return <p role="status" className="p-6 text-center">Abriendo…</p>;
  if ("error" in status) return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-bold">Gestor óptica</h1>
      <p role="alert">{status.error}</p>
      <Button onClick={retry}>Reintentar</Button>
    </main>
  );
  const { database } = status;
  // As at startup: the brand is only looks, so failing to read it does not stop the entry.
  const reload = () => loadStore(database).then((saved) => setStatus({ database, store: saved }), () => {});
  return (
    <AccessGate database={database} brand={<BrandMark store={status.store} />} onRestored={reload} notice={<UpdateNotice />}>
      {({ keys, onKeys, lock }) => <Shell database={database} keys={keys} onKeys={onKeys} store={status.store} onStore={(saved) => setStatus({ database, store: saved })} lock={lock} />}
    </AccessGate>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /><Toaster /></StrictMode>);
