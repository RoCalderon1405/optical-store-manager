/** What the patient sees from the link. Nothing is saved: the data leaves only in the message they send. */
import { Form } from "@base-ui/react/form";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../../common/Button";
import { today } from "../../../common/dates";
import { showPhone } from "../../../shared/validation";
import { isMinor, type PatientDraft, patientSchema } from "../domain";
import { BLANK, type RegistrationLink, registrationMessage } from "../registration";
import { whatsappLink } from "../../../shared/validation";
import { useFocusFirstError } from "../../../common/useFocusFirstError";
import { PatientFields } from "./PatientFields";
import "./registration.css";

const AUTOCOMPLETE: Record<keyof PatientDraft, string> = {
  name: "name", phone: "tel", email: "email", birthDate: "bday", guardianName: "off", guardianPhone: "off",
};

export function Registration({ link }: { link?: RegistrationLink }) {
  if (!link) return (
    <main className="registration">
      <h1>Este enlace no sirve</h1>
      <p>Pide a tu óptica que te envíe el enlace de registro otra vez.</p>
    </main>
  );
  return <RegistrationForm link={link} />;
}

function RegistrationForm({ link }: { link: RegistrationLink }) {
  const [draft, setDraft] = useState<PatientDraft>(BLANK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [hadGuardian, setHadGuardian] = useState(false);
  /** The message, once WhatsApp was opened with it. */
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState<"yes" | "no">();
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useFocusFirstError(form, errors);
  // Not on opening, only when moving between the form and what comes after it.
  useEffect(() => {
    if (!moved.current) return;
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, [message]);

  const guardian = isMinor(draft.birthDate, today()) || hadGuardian || !!errors.guardianName || !!errors.guardianPhone;
  const bind = (key: keyof PatientDraft) => ({
    name: key,
    value: draft[key],
    autoComplete: AUTOCOMPLETE[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const { value } = e.target;
      setDraft((d) => ({ ...d, [key]: value }));
      if (key === "guardianName" || key === "guardianPhone") setHadGuardian(true);
    },
  });

  function send() {
    const checked = patientSchema(today()).safeParse(draft);
    // Reversed so that the first message of each field is the one that stays.
    if (!checked.success) return setErrors(Object.fromEntries(checked.error.issues.map((i) => [String(i.path[0]), i.message]).reverse()));
    setErrors({});
    const text = registrationMessage(link.name, checked.data);
    // Right inside the click, or the browser blocks the new tab.
    window.open(whatsappLink(link.phone, text), "_blank", "noopener,noreferrer");
    moved.current = true;
    setCopied(undefined);
    setMessage(text);
  }

  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(message)).then(() => setCopied("yes"), () => setCopied("no"));

  return (
    <>
      <header className="registration-bar"><h1>{link.name}</h1></header>
      <main className="registration">
        {message ? (
          <>
            <h2 ref={heading} tabIndex={-1}>Falta un paso</h2>
            <p><b>Tus datos todavía no se han enviado.</b> En WhatsApp, toca el botón de enviar.</p>
            <a className="ui-button" data-variant="solid" href={whatsappLink(link.phone, message)} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
            <p>¿No se abre? Copia el mensaje y envíalo por WhatsApp al <span className="nowrap">{showPhone(link.phone)}</span>.</p>
            <Button onClick={copy}>Copiar mensaje</Button>
            <p role="status">{copied === "yes" ? "Mensaje copiado" : copied === "no" ? "No se pudo copiar. Selecciona el texto de abajo y cópialo." : ""}</p>
            {copied === "no" && <textarea className="ui-input" aria-label="Mensaje para copiar" readOnly rows={6} value={message} onFocus={(e) => e.target.select()} />}
            <Button variant="text" onClick={() => setMessage("")}>Corregir mis datos</Button>
          </>
        ) : (
          <Form ref={form} errors={errors} onFormSubmit={send}>
            <h2 ref={heading} tabIndex={-1}>Registro</h2>
            <p>Llena tus datos y envíalos por WhatsApp.</p>
            <PatientFields bind={bind} guardian={guardian} />
            <p className="ui-hint registration-privacy">Tus datos solo llegan a {link.name}, en el mensaje de WhatsApp que tú envías. Esta página no los guarda.</p>
            <Button type="submit" variant="solid">Enviar por WhatsApp</Button>
          </Form>
        )}
      </main>
    </>
  );
}
