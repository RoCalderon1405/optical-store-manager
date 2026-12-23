import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";
import "../common/common.css";
import { Button } from "../common/Button";
import { applyStoreColors } from "../common/storeColors";
import { Toaster } from "../common/Toast";
import { DatabaseError, openDatabase } from "../core/database/connection";
import { READY_PALETTES } from "../shared/palette";

applyStoreColors(READY_PALETTES[0]!);

function App() {
  const [status, setStatus] = useState<"loading" | "open" | { error: string }>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    openDatabase().then(
      () => setStatus("open"),
      (e: unknown) => setStatus({ error: e instanceof DatabaseError ? e.message : "No se pudo abrir la app. Recárgala." }),
    );
  }, [attempt]);

  const retry = () => { setStatus("loading"); setAttempt((n) => n + 1); };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-bold">Gestor óptica</h1>
      {status === "loading" ? <p role="status">Abriendo…</p>
        : status === "open" ? <p>La aplicación está en construcción.</p>
          : <><p role="alert">{status.error}</p><Button onClick={retry}>Reintentar</Button></>}
      <Toaster />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
