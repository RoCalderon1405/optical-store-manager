import { type ReactNode, useEffect, useState } from "react";
import type { Database } from "../../../core/database/connection";
import type { Keys } from "../../../core/encryption/encryption";
import { findAccess } from "../use-cases";
import { Screen } from "./Screen";
import { Setup } from "./Setup";
import { Unlock } from "./Unlock";

/** Shows the app only with the keys open. They live here, in memory: locking or reloading drops them. */
export function AccessGate({ database, children }: { database: Database; children: (session: { keys: Keys; lock: () => void }) => ReactNode }) {
  // undefined: not read yet. null: nobody has created the access.
  const [email, setEmail] = useState<string | null>();
  const [keys, setKeys] = useState<Keys>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    findAccess(database).then((a) => setEmail(a?.email ?? null), () => setFailed(true));
  }, [database]);

  if (failed) return <Screen title="Algo falló"><p role="alert">No se pudieron leer tus datos. Recarga la app.</p></Screen>;
  if (keys) return children({ keys, lock: () => setKeys(undefined) });
  if (email === undefined) return null;
  if (email === null) return <Setup database={database} onDone={(created, opened) => { setEmail(created); setKeys(opened); }} />;
  return <Unlock database={database} email={email} onOpen={setKeys} />;
}
