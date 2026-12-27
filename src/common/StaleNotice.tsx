import type { ReactNode } from "react";

/** A form whose save was refused: what is stored now (`children`), with what was typed still in the form. */
export function StaleNotice({ message, children }: { message: string; children: ReactNode }) {
  return (
    <div role="alert" className="mt-4">
      <p className="ui-error">{message}</p>
      <p>Ahora dice:</p>
      {children}
      <p>Lo que escribiste sigue aquí. Si guardas otra vez, se quedará lo del formulario.</p>
    </div>
  );
}
