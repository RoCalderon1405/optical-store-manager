import { type ReactNode, useEffect, useState } from "react";
import type { Database } from "../../../core/database/connection";
import type { Keys } from "../../../core/encryption/encryption";
import { findAccess } from "../use-cases";
import { BrandSlot, Screen } from "./Screen";
import { Setup } from "./Setup";
import { Unlock } from "./Unlock";

/** Shows the app only with the keys open. They live here, in memory: locking or reloading drops them. */
export function AccessGate({ database, brand, notice, onRestored, children }: {
  database: Database;
  brand: ReactNode;
  /** Shown under the password, where nothing typed is worth keeping. */
  notice?: ReactNode;
  /** The data came from a backup: what was read at startup has to be read again. */
  onRestored: () => Promise<void>;
  children: (session: { keys: Keys; onKeys: (keys: Keys) => void; lock: () => void }) => ReactNode;
}) {
  // undefined: not read yet. null: nobody has created the access.
  const [email, setEmail] = useState<string | null>();
  const [keys, setKeys] = useState<Keys>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    findAccess(database).then((a) => setEmail(a?.email ?? null), () => setFailed(true));
  }, [database]);

  const enter = (of: string, opened: Keys) => { setEmail(of); setKeys(opened); };

  const step = () => {
    if (failed) return <Screen title="Algo falló"><p role="alert">No se pudieron leer tus datos. Recarga la app.</p></Screen>;
    if (email === undefined) return null;
    if (email === null) return <Setup database={database} onDone={enter} onRestored={async (restored, opened) => { await onRestored(); enter(restored, opened); }} />;
    return <Unlock database={database} email={email} onOpen={setKeys} notice={notice} />;
  };
  // Only while open: what finishes after locking must not open the app again.
  if (keys) return children({ keys, onKeys: (next) => setKeys((open) => open && next), lock: () => setKeys(undefined) });
  return <BrandSlot value={brand}>{step()}</BrandSlot>;
}
