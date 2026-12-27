/** Above the fields of a new patient: send the registration link, or paste what came back. */
import { type FormEvent, useId, useState } from "react";
import { Button } from "../../../common/Button";
import { Dialog } from "../../../common/Dialog";
import { notify } from "../../../common/Toast";
import type { PatientDraft } from "../domain";
import { fromRegistration, readRegistrationMessage } from "../registration";
import { whatsappLink } from "../../../shared/validation";

/** The store's name and link; undefined while it has no name or WhatsApp. */
export type Invite = { storeName: string; url: string } | undefined;

export function RegistrationTools({ invite, phone, typed, onSetup, onUse }: {
  invite: Invite;
  /** The one in the form: the link goes to that chat if it is valid. */
  phone: string;
  /** Whether pasting would replace something. */
  typed: boolean;
  onSetup: () => void;
  onUse: (draft: PatientDraft, unreadDate: string) => void;
}) {
  const [pasting, setPasting] = useState(false);
  const [status, setStatus] = useState("");
  /** Shown to copy by hand when the browser does not let us. */
  const [manual, setManual] = useState(false);

  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(invite!.url))
    .then(() => notify("Enlace copiado"), () => setManual(true));
  const use = (draft: PatientDraft, unreadDate: string) => {
    onUse(draft, unreadDate);
    setPasting(false);
    setStatus("Datos pegados. Revísalos y toca «Guardar paciente».");
  };
  const title = useId();

  return (
    <section className="registration-tools" aria-labelledby={title}>
      <h2 id={title}>¿Que lo llene el paciente?</h2>
      <p>Envíale el enlace y, cuando te responda, pega aquí su mensaje.</p>
      <div className="registration-actions">
        {invite && (
          <>
            <a className="ui-button" target="_blank" rel="noopener noreferrer"
              href={whatsappLink(phone, `Hola, regístrate en ${invite.storeName} aquí: ${invite.url}`)}>Enviar enlace al paciente</a>
            <Button onClick={copy}>Copiar enlace</Button>
          </>
        )}
        <Button onClick={() => setPasting(true)}>Pegar registro</Button>
      </div>
      {!invite && (
        <>
          <p>Para enviar el enlace de registro, pon el nombre y el WhatsApp de tu óptica en Configuración.</p>
          <Button variant="text" className="setup-link" onClick={onSetup}>Ir a Configuración</Button>
        </>
      )}
      {manual && <input className="ui-input" aria-label="Enlace de registro" readOnly value={invite?.url ?? ""} onFocus={(e) => e.target.select()} />}
      <p role="status" className="registration-status">{status}</p>
      <Dialog open={pasting} onClose={() => setPasting(false)} title="Pegar registro">
        <Paste typed={typed} onUse={use} onCancel={() => setPasting(false)} />
      </Dialog>
    </section>
  );
}

/** Its own component so that each opening starts clean. */
function Paste({ typed, onUse, onCancel }: { typed: boolean; onUse: (draft: PatientDraft, unreadDate: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  function read(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation(); // the dialog is inside the patient form for React, which must not submit
    const found = readRegistrationMessage(text);
    if (found === "several") return setError("Hay más de un registro. Pega uno a la vez.");
    if (!found) return setError("No encontramos un registro en ese texto. Copia el mensaje completo.");
    const { draft, unreadDate } = fromRegistration(found);
    onUse(draft, unreadDate);
  }

  return (
    <form onSubmit={read}>
      {/* A plain textarea: a Base UI field would join the patient form. */}
      <label className="ui-field">
        <b>Mensaje de WhatsApp</b>
        <textarea className="ui-input" rows={8} value={text} aria-invalid={!!error} aria-describedby="paste-error"
          onChange={(e) => { setText(e.target.value); setError(""); }} />
      </label>
      <p id="paste-error" role="alert" className="ui-error">{error}</p>
      {typed && <p>Se reemplazará lo que ya escribiste en el formulario.</p>}
      <div className="form-actions">
        <Button onClick={onCancel}>Cancelar</Button>
        <Button type="submit" variant="solid">Usar estos datos</Button>
      </div>
    </form>
  );
}
