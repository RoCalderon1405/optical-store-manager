import "./zod";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import "../common/common.css";
import { Button } from "../common/Button";
import { applyStoreColors } from "../common/storeColors";
import { Toaster } from "../common/Toast";
import { type Database, DatabaseError, openDatabase } from "../core/database/connection";
import { AccessGate } from "../modules/access/screens/AccessGate";
import { Screen } from "../modules/access/screens/Screen";
import { READY_PALETTES } from "../shared/palette";

applyStoreColors(READY_PALETTES[0]!);

function App() {
  const [status, setStatus] = useState<"loading" | Database | { error: string }>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    openDatabase().then(
      (database) => setStatus(database),
      (e: unknown) => setStatus({ error: e instanceof DatabaseError ? e.message : "No se pudo abrir la app. Recárgala." }),
    );
  }, [attempt]);

  const retry = () => { setStatus("loading"); setAttempt((n) => n + 1); };

  if (status === "loading") return <p role="status" className="p-6 text-center">Abriendo…</p>;
  if ("error" in status) return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-bold">Gestor óptica</h1>
      <p role="alert">{status.error}</p>
      <Button onClick={retry}>Reintentar</Button>
    </main>
  );
  return (
    <AccessGate database={status}>
      {({ lock }) => (
        <Screen title="Todo listo">
          <p>La aplicación está en construcción.</p>
          <Button className="mt-6" onClick={lock}>Bloquear</Button>
        </Screen>
      )}
    </AccessGate>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /><Toaster /></StrictMode>);
